---
title: '阿里云安全从零到实战（八）：ACK 里的特权 Pod，容器不是边界'
toolId: 'aliyun-cloud-k8s'
category: 'security'
description: '云安全系列第八篇：从一个挂了宿主机根目录的 Pod 讲起，梳理 ACK 集群的镜像来源、RAM for ACK、RBAC、NetworkPolicy 与准入拦截，用授权评估视角找出特权工作负载，给出可复现的实验和验收清单'
keywords: [阿里云ACK, Kubernetes安全, 特权Pod, hostPath, RBAC, NetworkPolicy, 镜像扫描, Gatekeeper, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, emergency-response, linux-commands]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-compute, aliyun-cloud-data, aliyun-cloud-detection]
---

## 容器里能看见宿主机的文件

有一次在测试集群里排查问题，`kubectl exec` 进一个 Pod，顺手 `ls /host/etc`，宿主机的 `/etc` 全在眼前。不是什么漏洞利用——YAML 里写了一句 `hostPath: /`，把宿主机根目录挂进来了。

写这段配置的人只想着"要读宿主机上一个日志文件"，没想到这一行同时把整个根文件系统交了出去。如果容器里的应用有命令执行问题，或者镜像本身不可信，宿主机就没有边界了。

容器隔离是 namespace 和 cgroup 提供的，不是牢不可破的墙。特权开关一开，这层墙就形同虚设。这篇讲怎么在 ACK 里把这些开关找出来、收回去。

## 集群里要看哪几样

| 检查项 | 怎么查 | 出问题时的样子 |
|---|---|---|
| 镜像来源 | 工作负载 YAML 的 `image` 字段 | 来自个人仓库、用 `latest` 标签 |
| 镜像漏洞 | ACR 扫描或 `trivy image` | 基础镜像带着一堆已知 CVE |
| 工作负载权限 | `securityContext` | `privileged: true`、`hostPath`、`hostNetwork` |
| RBAC | ClusterRoleBinding | 普通服务账号绑了 cluster-admin |
| 应用身份 | RAM for ACK（RRSA） | 把长期 AK 塞进 Secret |
| 网络策略 | NetworkPolicy | 一个 Namespace 都没有，Pod 之间随便通 |
| 准入拦截 | Gatekeeper / Pod Security | 谁能建特权 Pod 全靠自觉 |

最难的一点在于：这些配置分散在不同资源里，光看工作负载不够，还得看谁有权创建这类工作负载。

排查按六步：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"列集群与命名空间","d":"先把账号里的 ACK 集群、Namespace 列出来，确认管控范围。容器环境的资产粒度比虚拟机细得多：一个集群里有多个命名空间，每个里面又跑着几十个 Pod。不先把范围框清楚，后面的排查就会失焦。","k":["列出所有 ACK 集群及其网络插件、版本","导出每个集群的 Namespace 列表和用途","标记生产集群，优先排查高权限配置"]},{"t":"查高权限绑定","d":"cluster-admin 绑给了谁，服务账号实际能做什么。Kubernetes 的 RBAC 一旦配错，一个 Pod 里的服务账号就可能拥有整个集群的权限。cluster-admin 是最危险的绑定，必须确认每一个的必要性。","k":["用 kubectl get clusterrolebinding 找出所有 cluster-admin 绑定","检查 Subject 是用户还是服务账号，后者风险更高","用 kubectl auth can-i 实测服务账号的真实权限"]},{"t":"找特权工作负载","d":"筛 privileged、hostPath、hostNetwork、hostPID 的 Pod。这几类配置能突破容器隔离，直接访问宿主机资源。正常情况下业务 Pod 不需要这些权限，出现就要查清楚为什么。","k":["用 kubectl 筛选带有 privileged、hostPath 等配置的 Pod","确认每个特权 Pod 都有明确的业务理由","检查 hostPath 挂载的路径，根目录或 etc 尤其危险"]},{"t":"看镜像与来源","d":"镜像来自哪个仓库、有没有做漏洞扫描、是不是固定版本。容器安全从镜像开始：来路不明的镜像可能自带后门，latest 标签让每次部署都变成未知版本，未扫描的镜像可能带着已知漏洞。","k":["检查 Pod 的 image 字段，确认来自可信镜像仓库","确认镜像版本是固定 tag 或 digest，不用 latest","把漏洞扫描接入镜像仓库，高危漏洞阻断部署"]},{"t":"设默认拒绝","d":"NetworkPolicy 默认拒绝东西向，准入策略拒绝特权 Pod。容器网络默认全通，一个 Pod 被攻陷可以横向访问所有服务。默认拒绝策略把网络收成白名单，准入策略则在源头拦掉危险配置。","k":["为关键 Namespace 配置默认拒绝的 NetworkPolicy","再用显式规则放行必要的服务间调用","配置准入策略，拒绝 privileged 和 hostPath 的 Pod"]},{"t":"验证与常态化","d":"用测试 YAML 验证拦截生效，把扫描放进 CI。策略配完不等于生效，必须用实际请求验证。把验证和镜像扫描固化进 CI 流程，才能防止后面的部署把防线突破。","k":["用 privileged 测试 Pod 确认被准入策略拒绝","用跨 Namespace 的请求确认 NetworkPolicy 生效","在 CI 里加镜像扫描和策略校验，问题镜像阻断发布"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="ACK 容器安全排查的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">列集群与命名空间</text><text class="dg-ts" text-anchor="start" x="132" y="154">先确认管控范围，别漏了小集群</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">查高权限绑定</text><text class="dg-ts" text-anchor="start" x="132" y="314">cluster-admin 给了谁，服务账号能做什么</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box-w" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">找特权工作负载</text><text class="dg-ts" text-anchor="start" x="132" y="474">privileged · hostPath · hostNetwork · hostPID</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">看镜像与来源</text><text class="dg-ts" text-anchor="start" x="742" y="154">来自哪个仓库 · 扫没扫 · 是不是 latest</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">设默认拒绝</text><text class="dg-ts" text-anchor="start" x="742" y="314">NetworkPolicy 默认拒绝，准入拦特权 Pod</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">验证与常态化</text><text class="dg-ts" text-anchor="start" x="742" y="474">拿测试 YAML 试拦截，把镜像扫描放进 CI</text></g>
</svg>
<figcaption>图 1：ACK 集群的六步排查。第 3 步找特权工作负载是重点，第 5 步的准入拦截决定问题会不会反复出现。点上面的「播放」看流程。</figcaption>
</figure>

## 特权开关打开之后，隔离还剩什么

有人觉得"容器只是进程，能看宿主机文件也没什么"。差别见下图：

<figure class="dg-figure" data-routes='["开了特权开关的 Pod","默认隔离的 Pod"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="普通 Pod 与特权 Pod 在宿主机可见性上的对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="78">开了特权开关的 Pod</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">能看到宿主机文件系统、进程与网络栈</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">容器里的命令执行问题直接变成宿主机问题</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">节点上的其它 Pod 不再是邻居，而是可达目标</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">镜像不可信时，风险没有下限</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">删掉这个 Pod，配置还在，随时会回来</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">默认隔离的 Pod</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">只看得到自己的文件系统与进程</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">NetworkPolicy 限制它能连谁</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">非 root 运行，只读根文件系统</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">镜像固定版本并扫过漏洞</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">准入策略挡住后来者</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">少数工作负载确实需要特权，但要有名单和理由</text>
<text class="dg-ts" x="410" y="332">其余一律由准入策略拒绝，不靠人自觉</text>
</g>
</svg>
<figcaption>图 2：特权 Pod 与默认隔离 Pod 的差别。特权不是洪水猛兽，但它应该是一份有理由的例外清单，而不是默认值。</figcaption>
</figure>

## 动手实验：找一个特权 Pod，再把它拦住

在实验集群里做，别拿生产练。

### 1. 列集群和命名空间

```bash
aliyun cs DescribeClustersV1 --profile sec-lab --RegionId cn-hangzhou
```

拿到集群 ID 后，把 kubeconfig 配好，然后：

```bash
kubectl get ns
kubectl get pods -A -o wide
```

### 2. 看谁有资格建特权 Pod

```bash
kubectl get clusterrolebindings -o wide
kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>
```

第二条会告诉你某个服务账号实际上能做什么。绑了 cluster-admin 的普通服务账号，先记下来。

### 3. 故意建一个特权 Pod

在实验 Namespace 里存成 `privileged-demo.yaml`，重点是 `securityContext.privileged: true` 和 `hostPath` 这两个字段：

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: sec-lab-privileged
  namespace: sec-lab
spec:
  hostNetwork: true
  containers:
  - name: demo
    image: busybox:1.36
    command: ["sleep", "3600"]
    securityContext:
      privileged: true
    volumeMounts:
    - name: host-root
      mountPath: /host
  volumes:
  - name: host-root
    hostPath:
      path: /
```

镜像换成你能拉到的那个。应用：

```bash
kubectl apply -f privileged-demo.yaml
```

### 4. 把它筛出来

```bash
kubectl get pods -A -o json | \
  jq -r '.items[] | select(.spec.containers[].securityContext.privileged==true) | .metadata.namespace + "/" + .metadata.name'
```

输出里有 `sec-lab/sec-lab-privileged`，说明筛出来了。再看看网络策略：

```bash
kubectl get networkpolicy -A
```

一个都没有的话，Pod 之间默认随便通——这本身就是发现。

### 5. 加准入拦截，再试一次

控制台路线：ACK 控制台 → 集群 → 安全与审计 → Pod Security / 策略管理，开启基线拦截。如果用 Gatekeeper，写一条 ConstraintTemplate 拒绝 `privileged: true`。

集群基线先跑一遍：

```bash
kube-bench
```

然后删掉刚才的 Pod，重新 `kubectl apply` 同一个 YAML。这次应该被拒绝，提示里写着违反策略。如果能建成功，说明准入没生效，回去看策略作用范围是否覆盖 `sec-lab` 这个 Namespace。

### 6. 镜像也看一眼

```bash
trivy image busybox:1.36
```

换成你实际用的镜像。ACR 控制台里也能开镜像扫描，结果比手动跑更便于长期看。

## 准入策略上线前，先当一周旁观者

有个团队把"拒绝 privileged"直接设成拦截模式，第二天早会就被业务堵了——一个日志采集 DaemonSet 起不来，告警全断。

后来他们改成先设审计模式，只看不拦，跑一周。一周里收上来十几条命中，逐条看下来，三条是真需要特权的，其余都是复制模板时带过来的多余字段。

那三条写进例外清单，注明用途和负责人。模板里的多余字段清掉。一周后再切拦截，没出问题。

重点不是 Gatekeeper 怎么配，是节奏。直接上拦截等于把"谁能改集群"这个权力从人手里收回来，但没先看清会碰到什么。审计模式就是先看清楚。

例外清单还得有人管。见过一份清单三年没更新，里面一半服务早下线了，特权配置还留着。每季度过一遍，比搞一次大清理管用。

## 优先级

- cluster-admin 绑给普通服务账号，先处理。
- 特权 Pod + 宿主机根目录挂载，先处理。
- 镜像来自不可信仓库、用 `latest`，先处理。
- 没有 NetworkPolicy，本周处理。
- 长期 AK 写在 Secret 里，换 RAM for ACK（RRSA）。RRSA 在 ACK 控制台 → 集群信息 → 服务账号令牌 Issuer 里配置，应用侧改一行配置就能用临时凭据。

第 6 篇讲过 `GetCallerIdentity` 那个教训——在 Kubernetes 里等价的动作是 `kubectl config current-context`，确认你说的是这个集群，不是另一个。

## 验收清单

- [ ] 账号里的 ACK 集群都列过，没有漏掉小集群
- [ ] ClusterRoleBinding 查过，通配符权限已记录
- [ ] 特权 Pod 用 jq 筛过，结果留档
- [ ] NetworkPolicy 查过，默认拒绝策略已规划
- [ ] 准入策略用测试 YAML 验证过确实能拦
- [ ] 镜像固定版本，扫描结果看过
- [ ] 实验 Pod 已删除，清理清单更新

## 常见问题（FAQ）

**Q：我们的日志采集 Pod 就必须特权，怎么办？**
那就把它列为例外，写清楚为什么需要、访问哪些宿主机路径，并把它的账号权限收到最小。例外可以有，但不能是默认值。

**Q：开了准入策略会不会把现有业务打挂？**
先设成告警 / 审计模式跑一周，看会拦哪些，确认清单里的都是该拦的，再切拦截。直接上拦截最容易出事故。

**Q：kubectl 那些命令在 ACK 上能用吗？**
能，ACK 就是标准 Kubernetes。托管版的控制面不用你管，工作负载侧的 API 都一样。

**Q：RAM for ACK 配置复杂吗？**
比想象中简单：集群开 RRSA，服务账号注解一下，应用里的 SDK 自动换临时凭据。值得做，因为它把长期 AK 从 Secret 里彻底拿掉了。

**Q：镜像扫描报一堆 CVE，都要修吗？**
先修高危且实际会被触发的。基础镜像升级能一次解决一大片，比逐个应用改快。别为了清零所有低危把项目拖住。

**Q：实验要花钱吗？**
ACK 集群本身有管理费，按量实例也计费。如果实验账号里还没建集群，可以先只做只读部分（列集群、看 RBAC、查 NetworkPolicy），等第 9 篇配告警时再决定要不要建。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：K8s 的检查点、命令与加固清单
- [应急响应工具箱](/tools/security/emergency-response)：第 10 篇云上事件处置会接回这里
- 系列第 9 篇：[ActionTrail、SLS 与检测告警](/tutorials/aliyun-cloud-detection)：前面查出来的问题，怎么在发生时被发现
- 系列第 6 篇：[ECS 与实例元数据，本机才看得见的边界](/tutorials/aliyun-cloud-compute)

八篇模块到这里，下一篇进入检测响应——先把「怎么发现」补齐，最后一篇再把十篇串成一套应急体系。
