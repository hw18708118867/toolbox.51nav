---
title: '阿里云安全从零到实战（五）：网络边界，安全组里多写的那一个网段'
toolId: 'aliyun-cloud-network'
category: 'security'
description: '云安全系列第五篇：从一条把内网段写成 0.0.0.0/0 的安全组规则讲起，梳理 VPC、路由、安全组、SLB、EIP、云防火墙与 WAF 各管哪一层，用授权评估视角找出全开放规则与公网入口，给出收敛步骤和动手实验'
keywords: [阿里云安全组, VPC, 云防火墙, WAF, 网络边界, EIP, SLB, 网络ACL, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, security-ports, cidr-calc, iptables]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-assets, aliyun-cloud-compute]
---

## 一条规则，多写了一个网段

有张安全组规则本来应该填 `10.0.0.0/8`，最后填成了 `0.0.0.0/0`，端口 22。填的人不是不懂，是复制上一行改的时候漏改了一位。

控制台里这两个值看着差不多，实际差的是"只有内网能连"和"全网都能连"。我见过好几次类似的事，所以现在审安全组有个习惯：凡是看到 `0.0.0.0/0`，先假设它是错的，再去找理由证明它对。

网络这块东西多，容易混。先把每一层管什么说清楚。

| 组件 | 管哪一层 | 常见错误 |
|---|---|---|
| VPC / 交换机 | 内网分段与地址规划 | 网段划得太乱，后面没法写白名单 |
| 路由表 | 流量往哪走 | 加了指向公网的路由却没限制源 |
| 安全组 | 实例级别的进出规则 | `0.0.0.0/0` 开管理端口 |
| 网络 ACL | 交换机级别，有允许和拒绝 | 规则顺序写反，或者忘了出站方向 |
| EIP / NAT 网关 | 实例怎么访问公网 | 闲置 EIP 不释放，NAT 出站不限制 |
| SLB / ALB | 流量分发 | 公网监听没挂 WAF，后端服务直接暴露 |
| 云防火墙 | 账号级互联网边界策略 | 只开了告警模式，没切拦截 |
| WAF | HTTP 层攻击防护 | 域名接进来了但没开拦截规则 |

安全组和云防火墙不是二选一。安全组贴在实例上，云防火墙管的是整个账号的互联网出入口，WAF 只管 HTTP 那一层。三层各管各的，少一层就多一个口子。

## 按六步查一遍

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"看清网络结构","d":"列出 VPC、交换机和路由表，先知道内网是怎么分的。网络是云上安全的地基，不清楚网段划分和路由走向，后面看安全组就是盲人摸象。把拓扑画出来，哪些子网能互通、哪些能出公网，一目了然。","k":["导出所有 VPC 的 CIDR 和交换机分布","检查路由表里的 0.0.0.0/0 指向，确认哪些子网能出公网","画一张简图，标出公网入口和内网分段"]},{"t":"逐条过安全组","d":"把入方向规则全导出来，筛来源为 0.0.0.0/0 的条目。安全组是云上最直接的防火墙，一条宽规则就能让管理端口暴露全网。逐条看过去，很多宽规则已经说不清是谁加的、为什么加。","k":["导出全部安全组规则，重点看入方向的授权对象","筛出来源 0.0.0.0/0 且端口是 22/3389/3306 的规则","给每条宽规则找业务依据，找不到就计划收敛"]},{"t":"看 SLB 与 EIP","d":"公网负载均衡的监听、绑定的 EIP、后面挂了什么服务。SLB 把流量分发到后端，一个对外端口可能对应一整个服务集群。要看清监听配置、健康检查、后端服务器组，才知道暴露面到底有多大。","k":["列出所有公网 SLB 的监听端口和协议","检查后端服务器组，确认有没有把管理端口也挂上去","核对 EIP 绑定关系，闲置 EIP 及时释放"]},{"t":"查边界防护","d":"云防火墙是不是拦截模式、WAF 有没有覆盖所有公网域名。安全组和边界防护是两道不同的关：安全组管端口，防火墙管流量，WAF 管应用层。三道门都关上，才谈得上纵深防御。","k":["确认云防火墙开启且为拦截模式，不是观察模式","核对 WAF 保护的域名清单，有没有漏掉公网业务","看最近告警日志，确认防护规则真的在起作用"]},{"t":"先改最危险的","d":"管理端口对全网开放的最先处理，改前截图，改后验证。不是所有宽规则都一样危险：SSH、RDP、数据库端口对全网开放，几乎等于把钥匙插在门上。按风险排序，先解决最致命的。","k":["把 22/3389 对 0.0.0.0/0 开放的规则列为最高优先级","改前截图留档，改后从外网用 telnet 或 nc 验证已关闭","把运维入口迁到堡垒机或跳板机，别直接暴露"]},{"t":"常态化巡检","d":"规则变更纳入审计，新开公网入口要能发现。网络配置会随业务迭代不断变化，今天收紧的规则，下周可能就被某次上线重新放开。把变更纳入审计并设告警，才能守住成果。","k":["开启配置审计，安全组变更自动记录","对新增 0.0.0.0/0 入方向规则设置告警","每周跑一次规则扫描，对比基线看有没有回退"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="阿里云网络边界排查的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">看清网络结构</text><text class="dg-ts" text-anchor="start" x="132" y="154">VPC · 交换机 · 路由表，先知道内网怎么分</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">逐条过安全组</text><text class="dg-ts" text-anchor="start" x="132" y="314">导出入方向规则，筛来源为 0.0.0.0/0 的条目</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">看 SLB 与 EIP</text><text class="dg-ts" text-anchor="start" x="132" y="474">公网监听、绑定地址、后面挂的服务</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">查边界防护</text><text class="dg-ts" text-anchor="start" x="742" y="154">云防火墙是否拦截模式，WAF 覆盖了哪些域名</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box-w" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">先改最危险的</text><text class="dg-ts" text-anchor="start" x="742" y="314">管理端口对全网开放的最先处理，改前截图</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">常态化巡检</text><text class="dg-ts" text-anchor="start" x="742" y="474">新开公网入口要能自动发现，不是等出事再看</text></g>
</svg>
<figcaption>图 1：网络边界的六步排查。先看清结构再动规则，避免"改了一条、断了另一条"。点上面的「播放」看流程。</figcaption>
</figure>

## 三层防护各管什么，容易搞混在哪

这张对照我写出来是因为评审时经常有人把三层混着说：

<figure class="dg-figure" data-routes='["常见的错误理解","各层的实际职责"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="安全组、云防火墙与 WAF 三层防护的职责与常见错误对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="80">常见的错误理解</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">装了 WAF 就不用管安全组了</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">云防火墙开告警模式就等于拦住了</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">内网互通所以安全组随便配</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">SLB 后面挂什么服务不重要</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">只看入方向，忘了出站也能外传</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">各层的实际职责</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">安全组：贴在实例上，管到端口</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">云防火墙：账号级互联网出入口</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">WAF：只管 HTTP 请求里的攻击</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">SLB：分发流量，后端仍要自己防护</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">出站规则决定数据能不能出去</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">三层是叠加关系，不是替代关系</text>
<text class="dg-ts" x="410" y="332">少配一层，就多一个没人管的口子</text>
</g>
</svg>
<figcaption>图 2：安全组、云防火墙和 WAF 的职责边界。三者叠加使用，任何一层都不能替另一层背锅。</figcaption>
</figure>

## 动手实验：找出那条全网开放的规则

全程在实验账号，profile 用 `sec-lab`。

### 先看网络结构

```bash
aliyun vpc DescribeVpcs --profile sec-lab \
  --query "Vpcs.Vpc[].{Id:VpcId,Cidr:CidrBlock,Name:VpcName}" --output table
```

```bash
aliyun vpc DescribeRouteTables --profile sec-lab \
  --query "RouteTables.RouteTable[].{Id:RouteTableId,Vpc:VpcId}" --output table
```

不用把所有路由都背下来，先有个全局概念：这个账号里有几个 VPC、网段分别是什么。后面写白名单时你会回来查。

### 导出安全组规则

```bash
aliyun ecs DescribeSecurityGroups --profile sec-lab \
  --query "SecurityGroups.SecurityGroup[].{Id:SecurityGroupId,Name:SecurityGroupName}" --output table
```

拿到 ID 后看规则：

```bash
aliyun ecs DescribeSecurityGroupAttribute --profile sec-lab \
  --SecurityGroupId <sg-id> \
  --query "Permissions.Permission[].{Dir:Direction,Proto:IpProtocol,Port:PortRange,Source:SourceCidrIp}" \
  --output table
```

看到 `Source` 是 `0.0.0.0/0`、`Port` 是 22 或 3389 或 3306，这条就是目标。端口范围如果是 `1/65535` 也一并标出来——有人图省事这么写，等于把所有端口都开了。

### 收敛它

先把当前规则截图。然后删掉那条全开放的，再按你的实际来源 IP 加一条。这里用 [CIDR 计算](/tools/security/cidr-calc) 核对掩码，别又写出一个 `/0`。

```bash
aliyun ecs RevokeSecurityGroup --profile sec-lab \
  --SecurityGroupId <sg-id> --IpProtocol tcp --PortRange 22/22 --SourceCidrIp 0.0.0.0/0
```

```bash
aliyun ecs AuthorizeSecurityGroup --profile sec-lab \
  --SecurityGroupId <sg-id> --IpProtocol tcp --PortRange 22/22 --SourceCidrIp <你的IP>/32
```

注意第一条是删规则，第二条是加规则，都是写操作。执行前用 `aliyun sts GetCallerIdentity --profile sec-lab` 确认账号——第 2 篇那个把生产 RDS 开成公网的事故，就差这一条命令。

### 验证

再跑一次 `DescribeSecurityGroupAttribute`。`0.0.0.0/0` 那条不在了、新加的 `/32` 在，就算完成。别只信命令返回成功，要再查一遍。

### 顺手看一眼公网入口

```bash
aliyun vpc DescribeEipAddresses --profile sec-lab \
  --query "EipAddresses.EipAddress[].{Ip:IpAddress,Bound:InstanceId,Status:Status}" --output table
```

```bash
aliyun slb DescribeLoadBalancers --profile sec-lab \
  --query "LoadBalancers.LoadBalancer[].{Id:LoadBalancerId,Type:AddressType,Addr:Address}" --output table
```

`AddressType` 是 `internet` 的 SLB，去 WAF 控制台 → 网站接入，确认域名已经接进来；云防火墙控制台 → 防护策略 → 互联网边界，确认是拦截模式而不是告警模式。

## 一次安全组评审，只问了三个问题

有次评审一批安全组规则，我没逐条抠参数，只问三个问题，大部分规则当场就说不清了。

第一个问题：这条规则是谁加的。查 ActionTrail，创建人和时间都在。如果是一个离职半年前的人加的，这条规则可以进待删清单——不是直接删，是至少要重新确认。

第二个问题：最近七天有谁从那个来源连过。安全组本身不记这个，得看 flow log 或云防火墙的流量日志。查不到流量的规则，留着只是多一个口子。

第三个问题：如果这条规则被滥用，最坏会怎样。22 端口对全网，最坏是机器被接管；数据库端口对全网，最坏是全表被拖走。影响大的先处理，别按条数平均用力。

那次最后删了十一条，缩了三条。有一条争议大，业务方坚持有人用，我们让它临时留一周，同时在云防火墙上加告警。一周没触发，就删了。

留一条带告警的规则，比当场争论半小时有效。

## 怎么排优先级

- 管理端口（22/3389）对全网开放，先处理。
- 数据库端口对全网开放，先处理。
- 端口范围写成 `1/65535` 的，逐条问清楚用途。
- 闲置 EIP、公网 SLB 没挂 WAF，放进本周。
- 出站方向没有任何限制，且业务确实不需要主动外连的，可以加固。

改规则前留一份导出，改完再导一次。两份放一起，就是这次变更的完整证据。端口含义不确定的查 [安全常见端口](/tools/security/security-ports)，掩码算不准的用 [CIDR 计算](/tools/security/cidr-calc)。

## 验收清单

- [ ] VPC 与网段列过一张表，写白名单时能查
- [ ] 所有安全组的入方向规则导出过，筛过 `0.0.0.0/0`
- [ ] 端口范围 `1/65535` 的规则也筛过
- [ ] 删除和新增规则前，都用 `GetCallerIdentity` 确认过账号
- [ ] 改前改后的规则各留了一份查询输出
- [ ] 公网 SLB 的 WAF 接入情况查过
- [ ] 云防火墙在拦截模式，不是只告警

## 常见问题（FAQ）

**Q：安全组规则和云防火墙规则冲突了听谁的？**
两边都会生效，不存在"谁覆盖谁"。更容易出问题的是你只改了一边，以为关掉了其实另一边还开着。排查时两边都要看。

**Q：改安全组会不会断业务？**
会，如果那条规则还有人在用。所以改之前先查 ActionTrail 和连接日志，确认最近有没有来源 IP 真的在用；不确定就先缩小范围而不是直接删。

**Q：内网之间也要限制吗？**
看业务。至少数据库和管理端口应该只开放给需要的网段。"内网都是可信的"这个假设在横向移动面前站不住。

**Q：`SourceCidrIp` 能不能写域名？**
安全组只认 CIDR，不认域名。域名解析会变，写进去也不安全。要用域名做策略的话得靠 WAF 或 DNS 层的方案。

**Q：出站方向真的要管吗？**
要。数据外传走的就是出站。很多账号入方向收得很紧，出站全放行，结果恶意进程照样能把数据送出去。

**Q：实验会不会花钱？**
本篇都是只读查询和改规则，不产生额外费用。云防火墙和 WAF 是商业服务，实验账号里如果没开通， Console 里看一眼状态就行，别为了做实验付费开通。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：网络暴露面的检查点、多平台命令与加固清单
- [安全常见端口](/tools/security/security-ports) / [CIDR 计算](/tools/security/cidr-calc)：查端口含义、算网段
- 系列第 3 篇：[我到底有哪些资产，公网能看见什么](/tutorials/aliyun-cloud-assets)
- 下一篇：[ECS 与实例元数据，最容易被忽略的本地边界](/tutorials/aliyun-cloud-compute)

网络管的是谁能连进来。连进来之后，实例本身还有什么边界，下一篇讲。
