---
title: '阿里云安全从零到实战（一）：云安全到底是什么，这十篇怎么走'
toolId: 'cloud-security-assistant'
category: 'security'
description: '阿里云安全系列教程总览：从一台 ECS 半夜被植入挖矿程序讲起，讲清责任共担模型、云上最常见的事故路径、授权评估视角的发现思路与防守者的修复优先级，并给出十篇系列的学习路线与实验环境要求'
keywords: [阿里云安全, 云安全入门, 责任共担, ECS, RAM, 云安全系列, 云上事故, 云安全学习路线, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, security-ports, emergency-response, system-log-analyzer]
relatedTutorials: [aliyun-cloud-lab, aliyun-cloud-assets, aliyun-cloud-iam, aliyun-cloud-detection, aliyun-cloud-incident-response]
---

## 一台 ECS 半夜开始挖矿，问题出在哪一步

有个月帮人看账单，ECS 比平时多出两千多。登录上去 `top`，一个没见过的进程占着 390% CPU。

查了一圈，没什么高级东西：EIP 开着 22，root 口令三年没换，应用配置里躺着一把 RAM 用户的 AK，权限是 AdministratorAccess。

后来再看别的事故，套路都差不多。机房里的老毛病搬上云，再叠两个云特有的东西：公网谁都能连，权限全靠 API。

这篇是整个系列的第一篇。我不打算先甩定义，而是先把「云上到底会怎么出事」讲清楚，你才知道后面九篇为什么要那么排。配套工具是 [云安全助手](/tools/security/cloud-security-assistant)，系列里每一步的检查命令和加固清单都能在那里按模块查到。

> 本系列只讨论**授权范围内**的资产排查与加固。文中的所有检查思路都以「看清楚自己的配置有没有问题」为目的，不涉及可用于未授权目标的利用步骤。

## 责任共担：哪些是阿里云的事，哪些是你的事

刚上云的人最容易踩的认知坑，是以为「买了云服务，安全就由云厂商兜底」。不是这样。

| 层次 | 典型服务 | 阿里云负责 | 你负责 |
|---|---|---|---|
| IaaS | ECS、云盘、VPC | 物理机、机房、虚拟化层、底层网络 | 镜像补丁、Guest OS 配置、安全组、账号密钥、数据 |
| PaaS | RDS、OSS、ACK | 宿主机、运行时底座、默认加密能力 | 账号权限、公网访问开关、桶策略、备份策略 |
| SaaS | 云呼叫中心等 | 应用本身几乎全部 | 账号、权限、数据分类、访问终端 |

简单说，云厂商管的是云别被打穿，你管的是自己放上去的东西别被拿走。开头那台 ECS 的弱口令和明文 AK，都算在你这边。

阿里云上有几条边界我一开始也搞错过：

- 安全组、RAM 策略、OSS Bucket Policy 这三个东西，阿里云不会替你「稍微收紧一点」，配成 `0.0.0.0/0` 就是真的对全网开放。
- 实例元数据服务 `100.100.100.200` 只在本机可达，但应用如果有 SSRF 漏洞，它就成了云端特有的跳板——这是传统机房里没有的攻击面。
- ActionTrail 默认有，但**你的操作日志能不能保全、保留多久、放在哪个账号**，取决于你怎么配。这三件事后面第 9 篇专门讲。

## 云上事故的六个环节

把那台挖矿机从头捋一遍，大概是这么六步。后面每篇都会在其中某一步停下来：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"公网入口暴露","d":"云上账号被攻破，绝大多数不是因为漏洞利用，而是因为入口本来就是敞开的。EIP、公网 SLB 或安全组把 22、3389、数据库端口暴露给全网，等于把管理界面挂在了互联网上，随时等着被扫描和爆破。这类配置往往不是一次完成的，而是某次排障临时放开后忘了收回，日积月累就成了缺口。","k":["核对所有 EIP 与公网 SLB 的监听端口，确认每个入口都对应明确的业务用途","检查安全组入方向，来源为 0.0.0.0/0 的管理端口必须收敛到内网或堡垒机","把运维入口迁到 VPN 后面，数据库与缓存只保留内网地址"]},{"t":"凭据被拿到","d":"攻击者拿到的是身份，不是系统漏洞。弱口令让你用一次爆破就能进门，长期 AK 泄露后可以在任何地方调用 API，硬编码在配置或代码里的密钥则会被仓库、镜像、日志一路带出去。云上的身份一旦失守，攻击者不需要突破网络边界，直接用你的权限操作资源。","k":["检查 RAM 用户是否开启 MFA，控制台登录必须强制二次验证","列出所有长期 AK，按最后使用时间排序，超过 90 天未用的直接禁用","用密钥扫描工具扫代码仓库与镜像，硬编码的密钥立即轮换"]},{"t":"权限被滥用","d":"RAM 用户被给了 AdministratorAccess，一个密钥就能操作整个账号的资源。权限过大让攻击者的每一步都畅通无阻：建 ECS、开端口、读 OSS、改安全组，全都不需要再破解什么。最小权限不是口号，而是把事故的影响面锁在最小范围里。","k":["列出所有绑定 AdministratorAccess 或 Action 为 * 的身份，逐个确认必要性","按实际调用记录收窄策略，只保留业务真正用到的 API 和资源","给高权限操作加上条件限制，比如来源 IP 或 MFA 校验"]},{"t":"工作负载落地","d":"ECS 或容器里跑起异常进程，CPU 与账单开始异常。此时已经不是配置问题而是安全事件：攻击者用你的资源挖矿、搭代理、做跳板，甚至写入 WebShell 持久化。云主机没有传统终端的防护视野，很多异常只能先从指标和账单上看出来。","k":["看 CPU、内存、网络出方向的异常峰值，尤其是夜间的持续高负载","核对账单里的新增资源类型与区域，陌生区域的实例优先排查","检查实例内是否有陌生进程、异常 cron 和新增的 SSH 公钥"]},{"t":"横向与外传","d":"用同一份凭据访问 OSS、RDS 和其它 ECS，扩大影响面。云上资源之间默认通过身份打通，一个泄露的 AK 往往能跨产品操作。攻击者会沿这条链把数据打包外传，或者用你的账号去攻击别人，让你承担最终责任。","k":["用 ActionTrail 查该身份访问过的所有产品与资源，确认有没有越界","检查 OSS 桶的下载日志和 RDS 的访问来源，找异常时间段的大流量","对跨账号、跨区域的调用设置告警，第一时间发现横向动作"]},{"t":"日志与复盘","d":"ActionTrail 里其实留着痕迹，关键是事发前有没有开全、有没有送到独立账号。审计日志能回答「谁在什么时候从哪调用了什么 API」，是复盘和追责的唯一依据。但如果日志只存在被攻破的账号里，攻击者第一件事就是删掉它。","k":["确认 ActionTrail 覆盖全部区域，管理事件和读事件都开启","把日志投递到另一个独立账号的 OSS 桶，并开启对象锁定","定期做一次恢复演练，确保真出事时能拿到完整的调用链"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="云上事故从公网暴露、凭据失陷、权限滥用、工作负载落地、横向外传到日志复盘的六个环节" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">公网入口暴露</text><text class="dg-ts" text-anchor="start" x="132" y="154">EIP / SLB / 安全组把管理端口开给全网</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">凭据被拿到</text><text class="dg-ts" text-anchor="start" x="132" y="314">弱口令 · 长期 AK · 写在配置里的密钥</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">权限被滥用</text><text class="dg-ts" text-anchor="start" x="132" y="474">RAM 用户被给了 AdministratorAccess</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box-w" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">工作负载落地</text><text class="dg-ts" text-anchor="start" x="742" y="154">ECS / 容器里跑起异常进程，CPU 与账单异常</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box-w" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">横向与外传</text><text class="dg-ts" text-anchor="start" x="742" y="314">用同一份凭据碰 OSS、RDS 与其它 ECS</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">日志与复盘</text><text class="dg-ts" text-anchor="start" x="742" y="474">ActionTrail 留着痕迹，前提是开全且送到独立账号</text></g>
</svg>
<figcaption>图 1：云上事故的六个典型环节。后面每篇会在其中一段停下来，讲清楚怎么发现、怎么修。点上面的「播放」可以看整条链是怎么推进的。</figcaption>
</figure>

注意这条链的顺序：**凭据和权限排在「植入挖矿程序」之前**。这就是云安全和传统主机安全的最大区别——先把身份管好，收益远大于事后查进程。

## 十篇怎么走

系列分成四个阶段，一共十篇。前四篇打地基，中间四篇进具体模块，最后两篇做检测和收口：

<figure class="dg-figure" data-routes='["入门地基（篇 1–4）","进阶实战（篇 5–10）"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="阿里云安全十篇系列教程的四阶段学习路线" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-p" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="80">入门地基 · 篇 1–4</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">01 云安全是什么 / 事故链与责任共担</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">02 搭一个不会出事的阿里云实验场</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">03 资产清单与公网暴露面</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">04 RAM：子账号、角色、策略与 AK</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">目标：看得清自己有什么、谁能碰</text>
</g>
<g data-route="b">
<rect class="dg-box-a" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">进阶实战 · 篇 5–10</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">05 网络边界 / 06 ECS 与元数据服务</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">07 OSS / RDS / KMS 数据安全</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">08 ACK 容器与特权 Pod</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">09 ActionTrail / SLS / 检测告警</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">10 云上应急响应与体系化治理</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">每篇一个闭环：概念 → 发现 → 修复 → 实操 → 验收</text>
<text class="dg-ts" x="410" y="332">读完十篇，目标是「拿到一个云账号就能动手查」</text>
</g>
</svg>
<figcaption>图 2：系列的四阶段路线。前四篇解决"看得清"，后六篇解决"改得动、查得全、防得住"，每篇都按同一套闭环结构展开。</figcaption>
</figure>

十篇不是十篇独立文章，后面的实验都建立在前面搭好的环境上。所以顺序建议照着走，尤其别跳过第 2 篇。

## 两种视角在这个系列里分别指什么

每篇都有「攻击者视角」和「防守者视角」两段。这里说的攻击者视角，边界是这样的：

- 攻击者视角 = 授权评估视角的风险识别。假设你手里有自己账号的只读权限，从外部可见信息和云端配置里找「这里开错了、那里权限太大了」。用的就是控制台、只读 CLI、基线扫描。
- 防守者视角 = 按 P0/P1/P2 排优先级去修，修完再验证一遍。

我不会写可用于未授权目标的利用步骤或 payload。这不是保守，是因为「怎么发现」这件事本身就足够有价值——大多数云上事故，根本不需要高级技术，只需要有人把公开可见的错误配置看一遍。

举个最小的例子。如果你的 OSS 桶是公共读，你不需要任何攻击工具，只要一条匿名请求就能验证问题存在：

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<bucket>.oss-cn-hangzhou.aliyuncs.com/<object>
```

返回 `200` 说明任何人都能读；修好之后应该是 `403`。这就是本系列里「发现 → 修复 → 验证」的最小闭环，第 7 篇会完整走一遍。

## 开始之前要准备什么

第 2 篇会带你把实验场搭起来，这里先说三条原则：

1. 绝不在生产账号上做实验。用另一个阿里云账号，或者至少单独建个资源组和专用 RAM 用户，实验资源一律打 `sec-lab` 标签。
2. 先设预算告警，再开任何按量资源。费用中心 → 预算管理，月度预算填 10 元，通知打开。比你事后盯着账单发呆有用。
3. 先开 ActionTrail 再动手。这样每次配置变更都有记录，出问题能倒查，改错了也知道该回滚哪一步。

工具方面，准备两样：`aliyun` CLI 和 `ossutil`。每篇我都会给控制台路径和 CLI 两套步骤。理解概念时控制台直观，批量检查时 CLI 快。

## 学完之后，你能做到什么

我不指望谁能记住所有 API。十篇走完，能带走的是三件事：

拿到一个云账号，半小时内说清楚里面有什么——哪些区域有资源、哪些资产有公网入口、哪些身份有高权限。第 3、4 篇练的就是这个，全是只读命令。

看到一个配置，能判断它该不该在那儿。比如安全组里一条 `0.0.0.0/0`，你能说出它对应图 1 的哪个环节、该归到 P0 还是 P2、收敛前要留什么证据。命令会更新，这种判断不会。

出事之后能按阶段处理，而不是凭记忆敲命令。第 10 篇会把凭据泄露、挖矿、勒索接到你已经熟悉的应急响应流程里。

另外说清楚两件这套内容不覆盖的事：等保测评和正式渗透测试报告要按流程找有资质的一方；想学具体攻击利用技术，这里也不写。目标很朴素——看完能对自己的云账号动手查，并且知道什么时候该找人。

## 常见问题（FAQ）

**Q：完全没接触过阿里云，能跟上吗？**
能。系列假设你会基本的 Linux 命令和 HTTP 是什么，不假设你用过阿里云。每个控制台操作都会写出大致菜单路径，界面改版时按关键词找即可。

**Q：为什么案例全部用阿里云，不讲 AWS？**
因为要能照着做。多云并列写的结果通常是每个平台都只讲一半；统一用阿里云，命令、控制台路径、账号结构、日志字段都能给到可复现的粒度。学会方法论后切到其它云只是查表。

**Q：实验要花多少钱？**
多数实验是只读检查，不花钱。少数需要建 ECS / OSS 桶 / RAM 用户的，按量计费通常是几毛到几块，且第 2 篇会教你设预算告警和清理脚本。不涉及需要购买商业版服务的场景。

**Q：我可以只看某几篇吗？**
可以，但第 3、4 篇建议别跳。后面所有实验都假设你已经能列出账号里的资产、知道 RAM 用户和角色是什么。第 9、10 篇则依赖前面开的 ActionTrail。

**Q：工具在这个系列里扮演什么角色？**
[云安全助手](/tools/security/cloud-security-assistant) 是速查和清单：哪类风险该查什么、每条命令怎么敲、加固动作有哪些。教程负责讲"为什么这么查、结果怎么判断"，两者配合用。

**Q：这套内容能替代正式的安全评估吗？**
不能。它是让你具备自查和看懂问题的能力，真要做合规测评或渗透测试，还是需要按单位流程找有资质的一方，并在明确授权范围内进行。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：本篇配套工具，八大模块的检查点、多平台命令与加固清单
- [安全常见端口](/tools/security/security-ports)：第 3 篇筛公网暴露面时会用到
- [应急响应工具箱](/tools/security/emergency-response)：第 10 篇云上事件处置会接回这里
- 系列第 9 篇：[ActionTrail、SLS 与检测告警](/tutorials/aliyun-cloud-detection)
- 系列第 10 篇：[云上应急响应与体系化治理](/tutorials/aliyun-cloud-incident-response)
- 下一篇：[先搭一个不会出事的阿里云实验场](/tutorials/aliyun-cloud-lab)
