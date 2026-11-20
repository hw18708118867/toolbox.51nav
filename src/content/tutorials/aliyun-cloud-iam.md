---
title: '阿里云安全从零到实战（四）：RAM 才是新边界，子账号、角色、策略与 AK'
toolId: 'aliyun-cloud-iam'
category: 'security'
description: '云安全系列第四篇：从一个硬编码在配置里的 RAM AK 讲起，系统梳理阿里云 RAM 用户、用户组、角色、权限策略与 STS 临时凭据，用授权评估视角找出通配符权限和闲置密钥，按最小权限原则收敛，并给出可复现的实验步骤与验收清单'
keywords: [阿里云RAM, 子账号权限, AccessKey, STS临时凭据, 最小权限, MFA, 权限策略, 云身份安全, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, password-gen]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-lab, aliyun-cloud-assets]
---

## 一个 AK，把整个账号翻了个底朝天

开头第一篇提到的挖矿机，真正的起点不是 SSH 弱口令，而是应用在配置文件里写死的一串 `LTAI...` 开头的 AccessKey。那串密钥对应的 RAM 用户挂着 `AdministratorAccess`——等于把整个云账号的钥匙塞进了 Git 仓库。

后来数了数，从拿到那把 AK 到开出第一台按量 ECS，中间一步"突破"都没有，全是正常 API 调用。

机房里拿到一台机器的 shell，还得想办法横向；云上拿到一把高权限 AK，整个账号就在一次调用里。所以这篇放在网络和数据之前——身份没理顺，后面改什么都是补窟窿。

## RAM 里到底有哪几种身份

先把名词理顺，不然看控制台会晕：

| 概念 | 是什么 | 典型用途 | 风险点 |
|---|---|---|---|
| 主账号 | 资源与账单的所有者 | 付款、账号级设置 | AK 泄露 = 全账号失守，平时应锁进保险柜 |
| RAM 用户 | 长期身份，有密码和/或 AK | 人用的控制台账号、程序用的服务账号 | 长期 AK、权限给大、离职未回收 |
| 用户组 | 一批用户共用的策略集合 | 按岗位批量授权 | 组权限过宽，成员全中招 |
| RAM 角色 | 可被"扮演"的身份，不固定属于某个人 | 应用访问云资源、跨账号访问 | 信任范围过宽，谁能 Assume 是关键 |
| STS 临时凭据 | 有过期时间的临时 AK | CI/CD、应用运行时 | 配置复杂，但比长期 AK 安全得多 |

一句话，人用 RAM 用户，程序优先用角色 + STS。长期 AK 能不用就不用，这是后面所有加固动作的出发点。

治理流程按六步走，每一步都有对应的只读命令：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"拉出身份全景","d":"列出所有 RAM 用户、用户组、角色及其策略，先知道账号里有多少把钥匙。身份盘点比资产盘点更难，因为它藏在策略文档和角色信任关系里。你不知道有多少身份，就谈不上管住它们。","k":["导出 RAM 用户、用户组、角色的完整列表，包含创建时间","把每个身份绑定的策略展开，不要只看策略名","特别关注有没有遗留的测试账号和离职人员账号"]},{"t":"找通配符与闲置","d":"重点看 AdministratorAccess、Action 为 * 的自定义策略，以及长期未用的 AK。通配符意味着「什么都能做」，闲置凭据意味着「没人管但还能用」。这两类身份是攻击者最喜欢的入口。","k":["按策略内容筛选，找出所有 Action 为 * 的授权","按 AK 最后使用时间排序，90 天未用的列入禁用清单","检查有没有开了 MFA 却仍用弱口令控制台密码的账号"]},{"t":"确认业务用途","d":"每条过宽权限都找业务方确认：到底要调哪些 API、访问哪些资源。别直接按「看起来合理」收窄，应用可能依赖某个你没注意到的接口。让业务方签字确认，是避免误伤也是明确责任。","k":["把过宽权限清单发给业务方，要求逐条说明用途","用 ActionTrail 的实际调用记录反推真正需要的权限","拿不到确认的先标记，等观察期结束再处理"]},{"t":"先禁用再收敛","d":"确认闲置或泄露的 AK 先置为 Inactive，策略按实际调用收窄。禁用是可逆的，删了就需要重建。先禁用观察几天，业务没报错再删除，这样最稳妥。","k":["把确认闲置的 AK 置为 Inactive，不要直接删除","观察 3 到 7 天，确认没有业务报错再彻底删除","按调用记录重写策略，用最小权限替换通配符"]},{"t":"改用临时凭据","d":"应用侧切到 RAM Role + STS，CI 侧用 OIDC，把长期 AK 从代码里彻底拿掉。长期密钥只要存在就有泄露风险，临时凭据会自动过期，是云上身份治理的终态。","k":["ECS 和容器改用实例角色，应用不再读取 AK","CI/CD 配 OIDC 联邦，用短期 token 换取访问权限","代码仓库里的密钥全部轮换，并确认历史提交也已清理"]},{"t":"验证与防复发","d":"重新生成凭据报告对比，密钥扫描进 CI，离职流程联动回收。权限治理不是一次性项目，新人入职、项目上线都会带来新的宽权限。把检查点嵌进流程，才能防止问题回潮。","k":["治理后重新导出报告，对比确认通配符和闲置 AK 已清零","在 CI 里加密钥扫描，代码含 AK 模式直接拦截","离职流程加上账号回收步骤，当天禁用所有相关凭据"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="RAM 身份与权限治理的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">拉出身份全景</text><text class="dg-ts" text-anchor="start" x="132" y="154">用户 · 用户组 · 角色 · 各自的权限策略</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">找通配符与闲置</text><text class="dg-ts" text-anchor="start" x="132" y="314">AdministratorAccess · Action=* · 长期未用的 AK</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">确认业务用途</text><text class="dg-ts" text-anchor="start" x="132" y="474">到底调哪些 API、访问哪些资源，逐条问清楚</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box-w" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">先禁用再收敛</text><text class="dg-ts" text-anchor="start" x="742" y="154">闲置 AK 置 Inactive，策略按实际调用收窄</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">改用临时凭据</text><text class="dg-ts" text-anchor="start" x="742" y="314">应用用 RAM Role + STS，CI 用 OIDC</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">验证与防复发</text><text class="dg-ts" text-anchor="start" x="742" y="474">凭据报告对比，密钥扫描进 CI，离职联动回收</text></g>
</svg>
<figcaption>图 1：RAM 权限治理的六步。先禁用再收敛是有意的——直接删掉密钥会让排查找不到线索。点上面的「播放」看完整流程。</figcaption>
</figure>

## 授权评估视角：怎么找出过宽的身份

你不需要任何攻击工具，用只读 API 就能把账号里的"钥匙"盘一遍。下面这些命令都在实验账号里跑。

### 1. 列出所有用户、组、角色

```bash
aliyun ram ListUsers --profile sec-lab
aliyun ram ListGroups --profile sec-lab
aliyun ram ListRoles --profile sec-lab
```

控制台对应位置：RAM 控制台 → 用户 / 用户组 / 角色。**重点记下创建时间很早、但最近没人提过的那些**——它们最容易被遗忘。

### 2. 看每个用户挂了哪些策略

```bash
aliyun ram ListAttachedUserPolicies --profile sec-lab --UserName <用户名>
```

命中 `AdministratorAccess` 的直接标 P0。自定义策略要看内容：

```bash
aliyun ram GetPolicy --profile sec-lab --PolicyName <策略名>
```

看到策略 Document 里写着 `"Action": "*"` 或 `"Resource": "*"`，或者 Resource 是 `acs:oss:*:*:*`（所有桶），就标出来找业务确认。

### 3. 列出长期 AK 及状态

```bash
aliyun ram ListAccessKeys --profile sec-lab --UserName <用户名>
```

返回里看 `Status` 和 `CreateDate`。活跃超过一年、又找不到明确用途的 AK，就是这次实验要处理的目标。

### 4. 看当前身份是谁

做权限变更前我习惯先跑这条。你以为自己在实验账号，profile 指错的情况真不少：

```bash
aliyun sts GetCallerIdentity --profile sec-lab
```

返回 `UserId`、`Arn` 和 `AccountId`。**每次做权限变更前跑一次**，确认自己没在生产账号上操作。第 2 篇那个"把生产 RDS 开成公网"的教训，一条 `GetCallerIdentity` 就能避免。

## 长期 AK 与角色临时凭据，差别在哪

这张对照图建议你截图存着，做方案评审时直接拿出来用：

<figure class="dg-figure" data-routes='["长期 AK","RAM Role + STS"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="长期 AccessKey 与 RAM 角色临时凭据在有效期、撤销、审计与适用场景上的对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="80">长期 AK：风险集中在一串字符串</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">没有有效期，泄露后一直可用</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">常被写进配置文件、环境变量、仓库</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">轮换要改所有引用点，容易漏</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">权限跟着人走，人离职了 key 还在</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">适用：确实没法改造的遗留系统</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">RAM Role + STS：钥匙有时效</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">临时凭据自动过期，窗口很小</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">不需要在代码里存任何长期秘密</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">CI 可用 OIDC 换取，无需配置 AK</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">权限绑定角色，人走角色还在但没人能扮演</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">适用：应用、CI/CD、跨账号访问</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">目标不是"管好长期 AK"，而是"让它消失"</text>
<text class="dg-ts" x="410" y="332">暂时做不到的，至少做到最小权限 + 定期轮换</text>
</g>
</svg>
<figcaption>图 2：长期 AK 与 RAM 角色临时凭据的对照。改造有成本，但每少一把长期 AK，就少一个"整个账号的钥匙"。</figcaption>
</figure>

## 动手实验：造一把过权 AK，再把它收回来

这个实验刻意制造一个"坏例子"，让你完整走一遍发现和收敛。全程在实验账号。

### 第一步：造一个过权的测试用户

控制台路线：RAM 控制台 → 用户 → 创建用户 `sec-lab-overpriv`，权限挂 `AdministratorAccess`，勾选生成 AK。把 AK 存在本地凭据管理器里（不要写进任何文件）。

CLI 路线验证：

```bash
aliyun ram ListAttachedUserPolicies --profile sec-lab --UserName sec-lab-overpriv
```

能看到 `AdministratorAccess` 就说明"坏例子"造好了。

### 第二步：用只读方式把它找出来

假装你不知道这个用户存在，按上面的第 2、3 步重新盘一遍：

```bash
aliyun ram ListUsers --profile sec-lab --query "Users.User[].UserName" --output table
aliyun ram ListAccessKeys --profile sec-lab --UserName sec-lab-overpriv
```

用户列表里多出一个名字带 `overpriv` 的账号，AK 列表里它的 `Status` 是 `Active`、`CreateDate` 就是刚才。

### 第三步：先禁用，不要直接删

```bash
aliyun ram UpdateAccessKey --profile sec-lab \
  --UserAccessKeyId <AK-ID> --Status Inactive --UserName sec-lab-overpriv
```

再跑一次 `ListAccessKeys`，`Status` 变成 `Inactive` 就对了。**先禁用而不是删除**，是为了保留这条线索；万一有业务在用它，禁用的影响也能快速回滚。

### 第四步：把策略换成最小权限

控制台路线：RAM 控制台 → 用户 → `sec-lab-overpriv` → 权限策略 → 移除 `AdministratorAccess`，改挂一条只读策略 `ReadOnlyAccess`。

这时再用这把 AK 去调用写操作（比如 `CreateInstance`），会收到 `Forbidden` —— 这就是收敛生效的直接证据。注意：**只在实验账号里试，别拿生产验证**。

### 第五步：验证并清掉测试数据

```bash
aliyun ram ListAttachedUserPolicies --profile sec-lab --UserName sec-lab-overpriv
aliyun ram ListAccessKeys --profile sec-lab --UserName sec-lab-overpriv
```

策略只剩 `ReadOnlyAccess`、AK 是 `Inactive`，本次实验就算完成。按第 2 篇的清理清单把用户和 AK 记上，系列结束前删除。

## 防守者视角：优先级怎么排

- **P0**：主账号 AK 存在、任何账号下的 `AdministratorAccess` 用户、`Action: *` 的自定义策略。
- **P1**：长期未用的活跃 AK、离职人员的 RAM 用户、用户组挂了过宽策略。
- **P2**：没开 MFA 的控制台用户、角色信任范围过宽、没做定期轮换。

还有一条容易忽略的：**密钥扫描要进 CI**。用一个简单的 grep 就能挡住最常见的失误：

```bash
grep -rE "LTAI|AKID" . --include=*.tf --include=*.yaml --include=*.json
```

返回非空就说明有疑似 AK 混进了代码。这比事后轮换便宜得多。密码生成可以顺手用 [密码生成器](/tools/security/password-gen) 做复杂口令，但 AK 这件事的重点从来不是复杂度，而是**它根本不该长期存在**。

## 一条最小权限策略长什么样

「最小权限」说起来容易，落到策略 JSON 上很多人就懵了。看一个具体的例子就清楚了。

假设一个应用只需要读取某个 OSS 桶里的对象，不需要写、不需要列桶、不需要碰任何其它服务。它的策略应该长这样：Action 只写 `oss:GetObject`，Resource 精确到 `acs:oss:cn-hangzhou:<账号ID>:<桶名>/*`，Condition 里可以再加来源 IP 或 VPC 限制。

对照一下常见的错误写法：Action 写 `oss:*`（包含了删除）、Resource 写 `acs:oss:*:*:*`（所有桶所有区域）、或者直接挂系统策略 `ReadOnlyAccess`（能读所有云服务的资源）。这三种都不是恶意，只是图省事，但泄露后的影响面差了几个数量级。

写策略时有个实用方法：**从 ActionTrail 反推**。让应用跑几天，把审计日志里它实际调用过的 API 列出来，只把这些 API 写进策略。第一次上线可以稍宽一点，观察一周后再收紧。这比凭想象写策略准确得多，第 9 篇会讲怎么配这类日志。

还有个容易忽略的点：策略是「允许」而不是「拒绝」。默认情况下 RAM 用户什么都不能做，你每加一条允许就多开一扇门。所以审策略的正确姿势是问「这条允许为什么存在」，而不是「还有没有该加的」。

## 验收清单

- [ ] 每次变更前都用 `aliyun sts GetCallerIdentity` 确认过账号
- [ ] 用户 / 组 / 角色三张清单都拉过，记下了创建时间
- [ ] 找出并记录了所有 `AdministratorAccess` 与 `Action: *`
- [ ] 实验中的过权 AK 已置为 `Inactive`，且验证过状态
- [ ] 策略已收敛到 `ReadOnlyAccess`，并确认写操作被拒绝
- [ ] 密钥扫描命令跑过，仓库里没有明文 AK
- [ ] 第 2 篇的清理清单已更新

## 常见问题（FAQ）

**Q：主账号 AK 到底该不该用？**
不该。它拥有账号下全部权限，泄露就是全账号失守。日常操作用 RAM 用户，程序用角色 + STS。主账号 AK 如果历史上有过，检查是否还活跃，尽快禁用。

**Q：禁用和删除 AK 有什么区别？**
禁用是可逆的，密钥还在但不能用；删除就找不回来了。排查阶段一律先禁用，确认没有业务依赖再删除。

**Q：权限收窄后业务报 `Forbidden`，怎么知道该补哪些权限？**
查 ActionTrail。里面记录了被拒绝的 API 调用和调用者身份，按实际调用补最小权限，不要一急之下把 `*` 加回去。第 9 篇会讲怎么配这类告警。

**Q：RAM Role + STS 改造成本很高，能先只做轮换吗？**
能。先把长期 AK 的轮换周期定下来、确保不写进代码，这是第一步。角色化改造可以按应用逐个来，别为了一步到位把项目拖死。

**Q：用户组到底有什么用？**
批量授权。按岗位建组（运维、开发、只读审计），人进组即继承权限，离职出组即回收——比逐个用户挂策略可靠得多。组本身挂了过宽策略，则所有成员一起中招，所以组的策略更要审。

**Q：这套和云安全助手工具怎么配合？**
切到「检查点与加固」里的「身份与密钥」，各云的只读验证命令都在，包括阿里云的 `aliyun ram ListUsers`。做批量排查时比手敲快。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：身份与密钥的检查点、多平台命令与加固清单
- [密码生成器](/tools/security/password-gen)：RAM 用户口令与 MFA 恢复码的生成
- 系列第 3 篇：[我到底有哪些资产，公网能看见什么](/tutorials/aliyun-cloud-assets)

身份和资产都看清了，下一步才是网络和数据。系列第 9 篇讲怎么把这些配置变更变成检测告警：[ActionTrail、SLS 与检测告警](/tutorials/aliyun-cloud-detection)。
