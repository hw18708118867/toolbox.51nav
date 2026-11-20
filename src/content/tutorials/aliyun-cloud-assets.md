---
title: '阿里云安全从零到实战（三）：我到底有哪些资产，公网能看见什么'
toolId: 'aliyun-cloud-assets'
category: 'security'
description: '云安全系列第三篇：从一次漏掉闲置 EIP 的复盘讲起，用阿里云控制台与 aliyun CLI 拉出账号、ECS、RDS、OSS、SLB、EIP 的完整资产清单，从授权评估视角看外部可见的暴露面，按优先级收敛安全组与公网入口，并给出可勾选的验收清单'
keywords: [阿里云资产清单, 公网暴露面, 安全组, EIP, SLB, OSS, 云资产治理, 标签, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, security-ports, cidr-calc]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-lab, aliyun-cloud-iam]
---

## 一台忘了删的 EIP，挂了三个月

做资产梳理时翻出过一台闲置 ECS。业务早不用了，EIP 还挂着，安全组是当初图省事配的 0.0.0.0/0，22 端口开着，系统镜像是半年前的。

没人记得是谁建的。查 ActionTrail 才知道，创建人半年前就离职了。

机房里不太会出现这种东西——一台机器占着机柜、耗着电、有资产编号，想忘都难。云上开一台几十秒，忘掉也是几十秒。

这篇就把"看清自己有什么"做成一套固定动作。所有命令都在第 2 篇搭好的实验账号里跑，不会碰生产。

## 资产清单要列哪几类

先明确范围。在阿里云账号里，跟暴露面直接相关的资产至少有这六类：

| 资产类型 | 控制台位置 | 最容易出的问题 |
|---|---|---|
| ECS 实例 | ECS 控制台 → 实例 | 公网 IP、老旧镜像、安全组过宽 |
| EIP | VPC 控制台 → 弹性公网 IP | 闲置未释放，仍绑定着资源 |
| SLB / ALB | 负载均衡控制台 | 公网实例后端直接暴露、没挂 WAF |
| RDS | RDS 控制台 → 实例 | 公网地址开着、白名单过宽 |
| OSS 桶 | OSS 控制台 → Bucket | 公共读 / 公共写、Bucket Policy 过宽 |
| 安全组 | ECS 控制台 → 网络与安全 → 安全组 | `0.0.0.0/0` 的 22 / 3389 / 数据库端口 |

再加一类"看不见但很重要"的：**RAM 用户与角色**。它们是能不能操作上述资产的钥匙，第 4 篇专门讲。

完整流程可以拆成六步，每一步都有对应的只读命令：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"列出账号与区域","d":"先确认自己能看到哪些账号、哪些区域有资源。跨区域遗漏是最常见的清单缺口：你在华东 1 清查得再仔细，华北 2 那台忘记的实例照样暴露在外。多账号环境下还要考虑成员账号，别只盯着主账号。","k":["在资源中心或各产品的区域列表里，逐个确认有资源的区域","如果用了多账号，通过资源目录拉取全部成员账号清单","把账号 ID 与区域记成一张表，作为后续所有查询的范围"]},{"t":"拉六类资产清单","d":"ECS、EIP、SLB、RDS、OSS、安全组逐类导出，形成一张总表。资产盘点的目标是「一张表看全」，而不是分散在各产品控制台里。导出时保留资源 ID、区域、创建时间和公网属性，这些字段后面判断风险时都要用。","k":["用各产品的 Describe/List 接口或控制台导出功能，逐类拉取","总表里至少包含资源 ID、区域、公网地址、创建时间四列","把安全组规则单独导出，它决定了入口是否真的暴露"]},{"t":"筛出公网入口","d":"从清单里挑出有公网 IP、公网 SLB、公网 RDS、公共桶的资源。这些是攻击者能直接触达的面，优先级远高于纯内网资产。很多风险不是「有没有漏洞」，而是「这个东西根本不该出现在公网」。","k":["筛出绑定了 EIP 的 ECS 和有公网监听的 SLB","检查 RDS 是否分配了公网地址，OSS 桶是否允许公共访问","把筛出的入口按暴露端口分类，管理端口优先处理"]},{"t":"判断业务必要性","d":"逐条问：这个入口是给谁用的？什么时候建的？还有人用吗？很多公网入口是某次临时排障留下的，业务早就结束了。判断必要性是收敛的前提，没有这一步就容易误伤正常业务。","k":["找业务方确认每个入口的用途和使用方，记录联系人","看最近 30 天的访问日志，无流量的入口优先关停","对确实要保留的入口，补上访问来源限制和到期复核时间"]},{"t":"收敛并留痕","d":"该关的关、该缩的缩，改动前后都留一份清单，便于回滚和复盘。收敛不是一锤子买卖：改错一次就得回滚，没有改动记录连回滚都无从下手。截图、导出配置、记下改动时间，是这一步的基本功。","k":["改前导出当前配置或截图，记录改动人和时间","按优先级分批收敛，先管理端口后业务端口","改后从外网验证入口确实关掉了，并观察业务有没有报错"]},{"t":"常态化巡检","d":"把这套查询做成定时任务，新资产出现公网入口时自动告警。资产清单不是一次性交付物，云上资源每天都在变。只有把盘点变成自动化流程，才能防止「清完没多久又乱了」。","k":["把六类资产的查询脚本化，每天或每周定时跑一次","对新增公网入口设置告警，推送到运维群","每月做一次全量复盘，对比清单看有没有遗漏"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="梳理云资产与公网暴露面的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">列出账号与区域</text><text class="dg-ts" text-anchor="start" x="132" y="154">先确认哪些账号、哪些区域真的有资源</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">拉六类资产清单</text><text class="dg-ts" text-anchor="start" x="132" y="314">ECS · EIP · SLB · RDS · OSS · 安全组</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">筛出公网入口</text><text class="dg-ts" text-anchor="start" x="132" y="474">公网 IP · 公网 SLB · 公网 RDS · 公共桶</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">判断业务必要性</text><text class="dg-ts" text-anchor="start" x="742" y="154">给谁用？什么时候建的？还有人用吗？</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box-w" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">收敛并留痕</text><text class="dg-ts" text-anchor="start" x="742" y="314">改前改后各留一份清单，便于回滚与复盘</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">常态化巡检</text><text class="dg-ts" text-anchor="start" x="742" y="474">新资产出现公网入口时，要能自动发现</text></g>
</svg>
<figcaption>图 1：资产梳理的六步流程。先列全，再筛公网入口，最后才动手收敛——跳过第一步直接改配置，就是开头那台 EIP 被忘掉三个月的原因。点上面的「播放」看每一步。</figcaption>
</figure>

## 授权评估视角：外部能看见什么

说到这儿有人会想是不是该拿扫描器扫一遍。不用。你只需要站在"一个只有公开信息的人"的立场，看看自己的资产对外露出了什么：

- **DNS 记录**：你自己的域名指向哪些公网 IP，有没有早该下线的解析还留着。
- **证书透明度日志**：为你的域名签发过哪些证书，有没有不认识的——可能是别人用你的域名申请了证书。
- **云厂商公开的地域 Endpoint**：只是确认资源所在区域，不涉及探测他人资产。
- **控制台的公网开关**：这条最关键，也是内部视角独有的——你能直接看到哪些资源开了公网访问。

两张视角的差别画在下面。自查的好处就在这儿——外面只能猜的，你能直接翻配置。

<figure class="dg-figure" data-routes='["外部视角","内部视角"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="内部控制台视角与外部可见视角在资产梳理上的对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="80">外部视角：只能看见露出来的</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">域名解析到哪些公网 IP</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">证书透明度日志里的陌生证书</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">公网端口是否可达、指向什么服务</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">桶的匿名访问返回 200 还是 403</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">看不到资产属于谁、是不是该存在</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">内部视角：能直接查配置和归属</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">六类资产的完整清单与创建时间</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">安全组具体放行了哪些 CIDR</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">公网开关是谁、什么时候打开的</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">EIP 是否绑定实例、是否仍在使用</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">标签与资源组能直接告诉你归属人</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">自查的优势：外部要猜的东西，你能直接查表</text>
<text class="dg-ts" x="410" y="332">把两张表并起来看，才知道哪些入口真该留</text>
</g>
</svg>
<figcaption>图 2：外部可见信息与内部配置视图的对照。云上自查的效率优势就在这里——不用猜，直接把自己的配置看全。</figcaption>
</figure>

## 动手实验：拉出自己的资产表

以下全部在实验账号里跑，用第 2 篇配好的 `sec-lab` profile。

### 1. 先确认哪些区域有资源

```bash
for r in cn-hangzhou cn-shanghai cn-beijing cn-shenzhen; do
  echo "=== $r ==="
  aliyun ecs DescribeInstances --region $r --profile sec-lab \
    --query "length(Instances.Instance)" --output table
done
```

预期输出：每个区域一个数字，没资源的显示 `0`。很多人漏资产就是因为他只看了常用区域。

### 2. 拉 ECS 与 EIP

```bash
aliyun ecs DescribeInstances --profile sec-lab \
  --query "Instances.Instance[].{Id:InstanceId,Name:InstanceName,Status:Status,PubIp:PublicIpAddress,IpId:InstanceNetworkType}" \
  --output table
```

```bash
aliyun vpc DescribeEipAddresses --profile sec-lab \
  --query "EipAddresses.EipAddress[].{Ip:IpAddress,Status:Status,Bound:InstanceId,Name:Name}" \
  --output table
```

重点看 `Bound` 为空的 EIP。它还在计费、还可能被误绑，是最典型的"忘了删"。

### 3. 拉安全组，筛出全开放规则

```bash
aliyun ecs DescribeSecurityGroups --profile sec-lab \
  --query "SecurityGroups.SecurityGroup[].{Id:SecurityGroupId,Name:SecurityGroupName,Desc:Description}" \
  --output table
```

拿到安全组 ID 后看具体规则：

```bash
aliyun ecs DescribeSecurityGroupAttribute --profile sec-lab \
  --SecurityGroupId <sg-id> \
  --query "Permissions.Permission[].{Dir:Direction,Port:PortRange,Proto:IpProtocol,Source:SourceCidrIp}" \
  --output table
```

看到 Entry 里来源写着 `0.0.0.0/0`、端口是 22 或 3389 或 3306，就是这次要处理的目标。

### 4. 看 SLB、RDS 与 OSS 的公网开关

```bash
aliyun slb DescribeLoadBalancers --profile sec-lab \
  --query "LoadBalancers.LoadBalancer[].{Id:LoadBalancerId,Addr:Address,Type:AddressType}" --output table
```

`AddressType` 为 `internet` 的公网负载均衡，要确认后面挂了 WAF 或只暴露必要端口。

```bash
aliyun rds DescribeDBInstances --profile sec-lab \
  --query "Items.DBInstance[].{Id:DBInstanceId,Class:DBInstanceClass}" --output table
```

RDS 的公网访问开关在实例详情里看，CLI 侧可以查属性确认 `InternetAddress` 是否存在。

OSS 的公共访问用 `ossutil` 加匿名 `curl` 验证（第 7 篇会完整走一遍），这里先列桶：

```bash
ossutil ls
```

### 5. 把结果填进一张表

别在脑子里记。建一个 `assets.csv`，列：资产类型 / ID / 区域 / 公网暴露 / 创建时间 / 归属人 / 是否仍需要 / 处理方式。前六列从上面的命令填，第七列找业务确认，第八列写"保留 / 收敛 / 释放"。

这张表就是你这个系列的"资产底账"，后面讲权限、网络、数据时都会回来查它。

## 防守者视角：按优先级收敛

拿到表之后别一口气全改，按这个顺序来：

1. **P0 — 立刻处理**：公网可达的数据库、公共读写的 OSS 桶、对全网开放的管理端口（22/3389）。这些是"门开着"级别的问题。
2. **P1 — 本周处理**：闲置 EIP、不再使用的 SLB、离职人员建的资产、没有归属人的资源。
3. **P2 — 纳入常态**：标签不全、命名不规范、老镜像未更新、没开 WAF 的公网入口。

收敛的时候保留两条纪律：**先截图/导出再改**（回滚依据），**改完再跑一次同样的查询验证**（不是"我觉得改好了"）。[安全常见端口](/tools/security/security-ports) 工具可以帮你快速判断某个端口暴露意味着什么，[CIDR 计算](/tools/security/cidr-calc) 用来核对白名单范围有没有写错。

## 一个下午的暴露面收敛实战

如果这是你第一次做资产梳理，照下面这个顺序走一遍，一个下午能完成，每一步都有明确产出。

第一步，打开 ECS 控制台的实例列表，把区域切到最左侧第一个，逐个区域往下点，记录每处的实例数。你会很快发现「我以为只有一个区域有资源」是错觉。产出：区域清单。

第二步，在 VPC 控制台的弹性公网 IP 页面，按绑定状态筛选未绑定的 EIP。这些资源还在计费，而且随时可能被误绑到新实例上。产出：闲置 EIP 列表。

第三步，打开安全组列表，逐个点进配置规则，把入方向里来源为 `0.0.0.0/0` 的规则抄下来。不要急着删——先抄下来，看一看端口，想想它当初为什么被开。产出：全开放规则表。

第四步，把前三步的三张表并起来，按「公网可达 + 端口敏感 + 没人认领」三个条件排序。排在最上面的就是 P0。在实验账号里挑一条，截图留档，改掉，再跑一次同样的查询验证。

第五步，把改前改后的截图放进清理清单，写一句「为什么改」。这句话在写复盘报告时比截图本身还有用。

做完这五步，你对「我有什么、外面能看见什么」的答案会具体得多。下次有人问我们云上暴露面大不大，你不用猜，直接把表拿出来。

## 验收清单

- [ ] 至少四个常用区域的 ECS 数量都查过了，不是只看默认区域
- [ ] 六类资产都进了 `assets.csv`，包括 EIP 和OSS 桶
- [ ] 筛出了所有 `0.0.0.0/0` 的安全组规则并逐条评估
- [ ] 闲置 EIP、无人认领的资产已列进 P1 清单
- [ ] P0 项在实验环境里已完成收敛，并跑了同样的查询验证
- [ ] 改动前后的查询结果都留了档

## 常见问题（FAQ）

**Q：账号里资源太多，一条条查太慢怎么办？**
先把范围缩到"有公网暴露的"——这就是第 3 步的意义。全量清单可以慢慢补，但公网入口必须先看完。批量脚本建议在你熟悉 CLI 之后再写，别一上来就拿生产账号练。

**Q：安全组规则看着没问题，为什么还是判断不了风险？**
因为安全组只是其中一层。SLB 的 listens、ECS 自身的 iptables、RDS 白名单、OSS Bucket Policy 都能独立放行。这张表要横着看，不能只盯一处。

**Q：`DescribeSecurityGroupAttribute` 返回的字段和我看到的不一样？**
不同 API 版本字段有差异，以你实际返回的 JSON 为准。关键是找到"来源 CIDR、端口范围、协议、方向"这四项，名字不同不要紧。

**Q：外部视角那几条需要装工具吗？**
不需要。DNS 记录用 `dig` 或直接看域名控制台；证书透明度信息可以用公开的查询网站；桶的匿名访问用 `curl`。本系列不引入扫描器，因为自查的优势本来就在内部配置视图。

**Q：这些实验会不会产生费用？**
本篇全是只读查询，不花钱。后面收敛规则时改的是配置本身，也不额外收费。真正要花几毛钱的是第 7 篇建 OSS 桶做公共读实验。

**Q：云安全助手在这里怎么用？**
切到「检查点与加固」标签，选「网络暴露面」和「存储桶与快照」，里面有阿里云 CLI 的只读验证命令和加固动作，可以直接复制。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：资产与暴露面的检查点、命令与加固清单
- [安全常见端口](/tools/security/security-ports) / [CIDR 计算](/tools/security/cidr-calc)：判断端口风险与核对白名单
- 系列第 2 篇：[先搭一个不会出事的实验场](/tutorials/aliyun-cloud-lab)
- 下一篇：[RAM 才是新边界：子账号、角色、策略与 AK](/tutorials/aliyun-cloud-iam)

资产表建好之后，下一个问题是：谁有权动这些东西。
