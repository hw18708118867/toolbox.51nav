---
title: '阿里云安全从零到实战（六）：ECS 与元数据服务，本机才看得见的边界'
toolId: 'aliyun-cloud-compute'
category: 'security'
description: '云安全系列第六篇：从一台没存 AK 却仍能访问云 API 的 ECS 讲起，梳理镜像补丁、实例角色 RAM Role、元数据服务 100.100.100.200 与 SSRF 风险，用授权评估视角检查实例配置与角色权限，给出加固步骤和实验方法'
keywords: [阿里云ECS, 实例元数据, 100.100.100.200, RAM Role, SSRF, 镜像补丁, 堡垒机, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, windows-patch-audit, linux-privesc]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-assets, aliyun-cloud-network]
---

## 一台没存 AK 的 ECS

有台 ECS 跑着内部工具，代码和配置里都没有 AK，看着挺干净。后来做代码评审的人发现一个图片代理接口，URL 参数可以填任意地址。

问题在于，服务器上有个只有本机才能访问的地址 —— `100.100.100.200`，阿里云 ECS 的元数据服务。实例绑定的 RAM 角色，它的临时凭据就挂在这个地址下面。如果应用能替外部请求发起一次本机访问，这条边界就不存在了。

这类问题叫 SSRF。我不打算讲怎么利用它，只讲一件事：**为什么元数据服务要强制 Token，以及你怎么确认自己的实例已经开了**。这是授权范围内对自己机器的检查。

## 这一层到底有什么

| 检查项 | 在哪看 | 出问题时的样子 |
|---|---|---|
| 系统镜像 | ECS 控制台 → 实例 → 镜像 | 半年没更新，带着已知漏洞上线 |
| 安全补丁 | 实例内 `yum update --security` / `apt list --upgradable` | 长期不打补丁 |
| 实例角色 | ECS 控制台 → 实例 → RAM 角色 | 角色挂着AdministratorAccess |
| 元数据访问 | ECS 控制台 → 实例 → 元数据 | 未强制 Token，任何本机请求都能读 |
| 远程管理 | SSH / 控制台 VNC | 22 端口对全网，root 直登 |
| 本地凭据 | 环境变量、配置文件、用户目录 | AK 明文写在里面 |

实例角色本身是个好东西——它让应用不用存长期 AK。但角色权限给大了，就又把整把钥匙挂回了元数据服务上。两件事要一起看。

排查顺序按这六步：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"列实例与镜像","d":"把实验账号里的 ECS 和用的镜像列出来，记下创建时间。实例是计算资产的主体，镜像决定了初始安全状态。一台用了三年没换过镜像的机器，很可能带着一堆早就该修的问题。","k":["导出所有 ECS 的实例 ID、规格、区域、创建时间","记录使用的镜像 ID 和镜像版本，标记过旧的自定义镜像","把长期不用的实例列入待释放清单"]},{"t":"查系统补丁","d":"在实例内看安全更新状态，确认有没有长期不打的补丁。云上主机补丁没人管是常态，但每一个未修的高危漏洞都是攻击者现成的台阶。补丁不止看内核，还要看 Web 组件和运行库。","k":["在实例内执行 yum check-update 或 apt list --upgradable","重点看内核、SSH、OpenSSL 这类关键组件的版本","不能立即打补丁的，先用安全组或 WAF 临时收敛入口"]},{"t":"看实例角色","d":"这台机器绑了哪个 RAM 角色，角色挂了什么策略。实例角色让应用不用存 AK 就能访问云资源，但如果角色权限过大，攻陷一台机器就等于拿到整个账号。角色权限要按应用实际需要给。","k":["列出每台实例绑定的 RAM 角色","展开角色策略，确认没有 AdministratorAccess 或通配符","确认没有实例根本不需要角色却绑了一个"]},{"t":"检元数据访问","d":"在实例里试一下不带 Token 能不能读到元数据，确认强制 Token 有没有开。元数据服务里的临时凭据是攻击者的目标，强制 IMDSv2 Token 能有效阻止 SSRF 直接读取。这是云主机特有的攻击面。","k":["在实例内 curl 169.254.169.254 测试，确认不带 Token 读不到数据","把实例元数据访问模式改为强制 Token","检查应用有没有把元数据内容写进日志或返回给前端"]},{"t":"收紧入口与权限","d":"关掉 root 直登、开强制 Token、把角色权限收到够用。前面几步发现了问题，这一步集中处理。改动要逐项验证，别一次性改太多导致出问题定位不了。","k":["修改 SSH 配置禁用 root 登录，改用普通用户加 sudo","开启强制 Token 后确认应用仍能正常读取需要的元数据","按实际调用收窄角色策略，去掉用不到的权限"]},{"t":"验证与常态化","d":"改完再试一次，把镜像和补丁纳入定期更新。安全加固不是做一次就完：新实例还在用老镜像，新漏洞还在不断出现。把检查变成周期任务，才能跟得上变化。","k":["重新执行前面的检查命令，确认所有项都通过","用加固后的实例制作新镜像，替换老旧自定义镜像","把补丁检查纳入每月运维日程，新漏洞出来时紧急跟进"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="ECS 与元数据服务排查的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">列实例与镜像</text><text class="dg-ts" text-anchor="start" x="132" y="154">ECS 清单 · 镜像版本 · 创建时间</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">查系统补丁</text><text class="dg-ts" text-anchor="start" x="132" y="314">安全更新有没有长期不打</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">看实例角色</text><text class="dg-ts" text-anchor="start" x="132" y="474">绑了哪个角色，角色挂了什么策略</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box-w" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">检元数据访问</text><text class="dg-ts" text-anchor="start" x="742" y="154">不带 Token 能不能读到，确认强制开关</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box-w" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">收紧入口与权限</text><text class="dg-ts" text-anchor="start" x="742" y="314">关 root 直登 · 开强制 Token · 收角色权限</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">验证与常态化</text><text class="dg-ts" text-anchor="start" x="742" y="474">改完再试一次，镜像与补丁纳入定期更新</text></g>
</svg>
<figcaption>图 1：ECS 与元数据服务的六步排查。第 4 步是云上特有的检查，传统主机安全里没有对应项。点上面的「播放」看流程。</figcaption>
</figure>

## 元数据服务：开着和关着的差别

阿里云 ECS 的元数据地址是 `100.100.100.200`。应用通过它拿实例 ID、区域、内网 IP，也通过它拿绑定角色的临时凭据。

以前默认不需要 Token，任何本机进程（或者能替你发本机请求的外部输入）都能直接读。现在可以在 ECS 控制台 → 实例 → 元数据里打开"强制使用 Token"。打开之后，不带 Token 的请求会被拒绝。

差别见下图。这个开关不花钱、不影响正常的 SDK 调用（SDK 会自动带 Token），但能挡掉一大类问题。没理由不开。

<figure class="dg-figure" data-routes='["未强制 Token","强制 Token 后"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="元数据服务未强制 Token 与强制 Token 后的行为对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="80">未强制 Token</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">本机任意进程可直接读元数据</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">应用有 SSRF 入口就等于把凭据挂出去</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">角色权限多大，泄露影响就多大</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">日志里通常看不出异常请求</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">换取凭据不需要任何额外条件</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">强制 Token 后</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">要先 PUT 拿 Token，且限定 TTL</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">简单 SSRF 请求拿不到有效数据</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">SDK 自动处理，正常业务无感</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">可配合 hop limit 进一步收紧</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">角色权限仍要单独收敛</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">开关本身不解决权限过大的问题</text>
<text class="dg-ts" x="410" y="332">Token + 最小权限角色，两件事一起做</text>
</g>
</svg>
<figcaption>图 2：元数据服务强制 Token 前后的差别。这是云上特有的一道边界，Linux 主机基线检查里通常不包含它。</figcaption>
</figure>

## 动手实验：在实验实例上看一圈

先确认实验账号里有一台按量 ECS。没有的话开最小规格，做完释放。后面的命令分两类：一类在 CI 机器（你自己的电脑）上跑，一类 SSH 到实例里跑。

### 1. 在电脑上列实例和角色

```bash
aliyun ecs DescribeInstances --profile sec-lab \
  --query "Instances.Instance[].{Id:InstanceId,Name:InstanceName,Image:ImageId,Role:RamRoleName,PubIp:PublicIpAddress}" \
  --output table
```

`Role` 一列有值的，就是绑了实例角色。`Image` 记下来，去镜像控制台看它是什么时候发布的——太老的自定义镜像本身就是风险。

### 2. 看角色的策略

```bash
aliyun ram ListRoles --profile sec-lab --query "Roles.Role[].RoleName" --output table
aliyun ram ListAttachedRolePolicies --profile sec-lab --RoleName <角色名>
```

看到 `AdministratorAccess` 就标出来。第 4 篇讲过的收敛方法在这里同样适用：按实际调用的 API 收窄。

### 3. SSH 进实例，试一下元数据

下面两条在实例里跑：

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://100.100.100.200/latest/meta-data/
```

```bash
curl -s -X PUT "http://100.100.100.200/latest/api/token" \
  -H "X-aliyun-ecs-metadata-token-ttl-seconds: 21600"
```

第一条不带 Token，第二条先取 Token。在没开强制 Token 的实例上，第一条返回 `200`，第二条也能拿到一串 Token；开了强制 Token 之后，第一条会返回 `401`。

这就是判断开关是否生效最直接的办法，比在控制台里翻配置快。

> 这两条命令只在实验实例上跑。读取实例角色凭据不是本节的目的，也没必要做。

### 4. 看补丁状态

按实例系统选一条：

```bash
yum update --security --assumeno     # CentOS / Alibaba Cloud Linux
apt list --upgradable                # Ubuntu / Debian
```

`--assumeno` 和只看不装，不会真的改系统。输出里如果有一长串安全更新没装，说明这台机器的补丁流程该补上了。对应到 [Windows 补丁漏洞审计](/tools/security/windows-patch-audit) 那套思路：补丁维度的问题得单独查。

### 5. 收敛并验证

控制台路线：ECS 控制台 → 实例 → 元数据 → 打开"强制使用 Token"；同时把 root 直登关掉，改成普通用户 + sudo，远程管理走堡垒机。

改完回到实例里重跑第 3 步的第一条 `curl`。返回 `401` 就对了。角色权限按第 2 步的结果收敛，再跑一次 `ListAttachedRolePolicies` 确认。

## 镜像比补丁更该先看

有次排查一台老 ECS，补丁欠款一大堆，运维说"排期打"。我让他们先看镜像来源——两年前从别人账号复制过来的自定义镜像，里面装了什么没人说得清。

后来那台机器重装了官方镜像，补丁只剩常规更新。比一条条打省事得多。

所以我的顺序是先问镜像从哪来，再看补丁状态。官方镜像 + 自动更新能消掉一大半问题；自定义镜像得有明确的维护人和更新流程，否则它就是一个带着未知软件的老底子。

ECS 控制台 → 镜像 → 自定义镜像，把每个镜像的创建时间和最后使用时间列出来。没人用的删掉，还在用的找维护人。这一步十分钟能做完，收益比追一堆 CVE 大。

## 优先级怎么排

- 实例角色挂了 `AdministratorAccess`，先处理。
- 元数据没强制 Token，且应用有 HTTP 代理 / URL 拉取类功能，先处理。
- root 直登 + 22 端口对全网，先处理。
- 镜像半年以上没更新、安全更新积压，本周处理。
- 环境变量或配置里还有长期 AK，逐步换成角色。

远程管理这件事多说一句：`iptables` 不是必须自己写，但你要知道规则从哪来。工具箱里的 [Iptables 命令生成器](/tools/security/iptables) 能按来源 IP 生成规则，比手敲稳妥。

## 验收清单

- [ ] 实例清单里每台都有镜像版本、角色、公网地址的记录
- [ ] 所有实例角色挂的策略都查过，通配符的已标出
- [ ] 在实验实例里验证过不带 Token 的元数据请求返回 401
- [ ] 系统安全更新状态看过，积压项已记录
- [ ] root 直登已关闭，管理入口走堡垒机
- [ ] 长期 AK 的存留情况查过，能换角色的已排期
- [ ] 第 2 篇的清理清单更新过

## 常见问题（FAQ）

**Q：强制 Token 会不会让现有应用报错？**
用官方 SDK 的不会，SDK 自动处理 Token。自己手 `curl` 元数据地址的脚本会挂——这其实是好事，它帮你找出了那些绕过 SDK 直读元数据的代码。上线前在实验机上先试一遍。

**Q：实例角色和 RAM 用户有什么区别？**
用户是长期身份，有密码和 AK；角色没有固定凭据，由实例通过元数据换取临时凭据。程序优先用角色，理由第 4 篇讲过。

**Q：元数据服务能整个关掉吗？**
不建议。很多正常功能依赖它拿实例 ID、区域等信息。开强制 Token 比关掉更实际。

**Q：没有公网 IP 的实例还要查吗？**
要。SSRF 请求是从实例内部发起的，跟它有没有公网 IP 没关系。而且内网实例上的角色权限往往还更大。

**Q：补丁和镜像哪个优先？**
先看镜像来源。来路不明的自定义镜像可能本身就带了东西，比补丁更该查。官方镜像再按补丁状态排。

**Q：这套检查云安全助手里有吗？**
有。「检查点与加固」里的"实例元数据服务"那条，给了阿里云的实例列表命令和实例内的验证方法，可以直接复制。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：计算与元数据的检查点、命令与加固清单
- [Windows 补丁漏洞审计](/tools/security/windows-patch-audit)：补丁维度的系统自查
- [Iptables 命令生成器](/tools/security/iptables)：远程管理来源限制
- 系列第 5 篇：[网络边界，安全组里多写的那一个网段](/tutorials/aliyun-cloud-network)
- 下一篇：[OSS 桶、RDS、快照与 KMS](/tutorials/aliyun-cloud-data)

实例这层看完，接下来是数据。云上数据外泄的案例里，桶配错的比例高得离谱。
