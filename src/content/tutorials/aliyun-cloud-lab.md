---
title: '阿里云安全从零到实战（二）：先搭一个不会出事的实验场'
toolId: 'aliyun-cloud-lab'
category: 'security'
description: '云安全系列第二篇：从一次误把生产 RDS 开到公网的教训讲起，给出一套可复用的阿里云实验环境搭建流程——专用账号、预算告警、最小权限 RAM 用户、ActionTrail 送独立日志账号、aliyun CLI 与 ossutil 验证、资源组与标签规范、实验后清理清单'
keywords: [阿里云实验环境, 云安全实验, RAM用户, ActionTrail, 预算告警, aliyun CLI, ossutil, 资源组, 标签, 云上红线]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-assets, aliyun-cloud-iam]
---

## 一次实验，把生产 RDS 开到了公网

带人做演练时出过一次状况。学员在自己账号里练"关掉数据库公网访问"，练完顺手在生产账号又做了一遍——他以为自己在关，其实把一台原本私网的 RDS 开到了公网。

他截图发群里说搞定了。我看到实例名就觉得不对，十几分钟后改回去。从那以后我不太相信"小心一点就行"这种话。要在云上试错，就得有个跟生产彻底分开的地方。

这篇就把这套实验场搭起来。后续九篇的所有实验都基于它，所以这一步别省。配套速查还是 [云安全助手](/tools/security/cloud-security-assistant)。

## 三条红线，先记住再动手

<figure class="dg-figure" data-routes='["红线：做了就可能出事","绿灯：照这个来"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="云安全实验环境的三条红线与对应的绿灯做法对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g><rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/><text class="dg-tb" x="204" y="80">红线：做了就可能出事</text><text class="dg-ts" x="44" y="112" text-anchor="start">在生产账号里练开关公网访问</text><text class="dg-ts" x="44" y="136" text-anchor="start">用主账号 AK 跑脚本、写进配置文件</text><text class="dg-ts" x="44" y="160" text-anchor="start">为了"看清楚"临时关掉 ActionTrail</text><text class="dg-ts" x="44" y="184" text-anchor="start">复用生产环境的密钥、桶、数据库</text><text class="dg-ts" x="44" y="216" text-anchor="start">实验资源不命名、不打标签、不清理</text></g>
<g><rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/><text class="dg-tb" x="616" y="80">绿灯：照这个来</text><text class="dg-ts" x="456" y="112" text-anchor="start">专用实验账号，与生产完全隔离</text><text class="dg-ts" x="456" y="136" text-anchor="start">RAM 实验用户 + 最小权限 + MFA</text><text class="dg-ts" x="456" y="160" text-anchor="start">ActionTrail 全开，日志送独立账号</text><text class="dg-ts" x="456" y="184" text-anchor="start">预算告警 + 费用上限，花超立刻知道</text><text class="dg-ts" x="456" y="216" text-anchor="start">资源打 sec-lab 标签，实验后逐个清理</text></g>
<g><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g><rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/><text class="dg-tb" x="410" y="314">实验环境本身，就是第一道防线</text><text class="dg-ts" x="410" y="332">先有边界，再谈动手；先能回滚，再谈试错</text></g>
</svg>
<figcaption>图 1：实验环境的红线与绿灯。左边每一条都是真实踩过的坑，右边是这套系列统一采用的做法。</figcaption>
</figure>

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"开专用账号与预算","d":"实验环境和生产环境必须物理隔离。另开一个阿里云账号作为实验账号，第一件事是设月度预算与通知，把花钱这件事关进笼子。云上误操作最直接的后果就是账单爆炸，预算告警能让你在损失扩大前收到通知。","k":["用独立邮箱注册实验账号，不与生产账号共用登录凭据","在费用中心设置月度预算，阈值设为预计费用的 80% 并绑定通知","开启账单明细导出，每周核对一次资源消耗"]},{"t":"建 RAM 实验用户","d":"不要用主账号登录操作。主账号拥有全部权限，一旦误删或泄露，后果不可逆。建一个专用 RAM 用户，只给实验需要的权限，开启 MFA，把日常操作限制在这个受限身份里。","k":["创建 RAM 用户并绑定最小权限策略，不要直接挂 AdministratorAccess","为该用户开启 MFA，按需要选择控制台登录或仅 API 访问","把 AK 存进本地加密的凭据文件，不要写进脚本或提交到仓库"]},{"t":"开 ActionTrail","d":"实验过程中的每一步操作都会留在审计日志里，这既是复盘材料，也是让你看清自己到底做了什么的最好方式。把跟踪覆盖全部区域，管理事件与读事件都记，日志送到另一个独立账号的 OSS 桶，避免被误删或篡改。","k":["在 ActionTrail 里创建跟踪，区域选择全部，事件类型勾选管理与读事件","投递目标选另一个账号的 OSS 桶，并开启版本控制","做一次测试操作并在日志里查到，确认链路真的通了"]},{"t":"配 CLI 与 ossutil","d":"命令行工具是后续所有实验的基础。配置 aliyun CLI 与 ossutil，用一条只读命令验证身份与区域都通。先把工具链跑顺，后面的实验才能真正动手，而不是卡在认证和权限问题上。","k":["安装 aliyun CLI 与 ossutil，用 RAM 用户的 AK 配置 profile","执行 describe-regions 之类的只读命令，确认身份和区域都正确","把凭据配置放在非代码目录，避免被 git 误提交"]},{"t":"定标签与资源组","d":"所有实验资源统一打 sec-lab 标签并归入一个资源组，为事后清理做准备。云上资源散落在各个产品里，没有标签就得靠记忆去找。标签是清理清单的基础，也是后续按标签批量释放的唯一依据。","k":["创建 sec-lab 标签，每建一个资源就打上","把实验资源归入同一个资源组，方便在控制台集中查看","标签键值保持统一，不要出现 sec-lab、seclab 两种写法"]},{"t":"写清理清单","d":"每做完一个实验就把资源记进清单，系列结束时按标签逐个确认释放。实验资源不清理，轻则持续扣费，重则留下被遗忘的公网入口。清单是实验纪律的最后一道关。","k":["用表格记录资源 ID、区域、创建时间和用途","每完成一个实验就更新清单，不要攒到最后一起记","系列结束时按标签检索，逐个确认释放并核对账单归零"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="搭建阿里云安全实验环境的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">专用账号与预算告警</text><text class="dg-ts" text-anchor="start" x="132" y="154">与生产隔离，先设月度预算和通知</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">建 RAM 实验用户</text><text class="dg-ts" text-anchor="start" x="132" y="314">不用主账号，最小权限 + MFA</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">全区域开 ActionTrail</text><text class="dg-ts" text-anchor="start" x="132" y="474">日志送到另一个账号的独立 OSS 桶</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">配 CLI 与 ossutil</text><text class="dg-ts" text-anchor="start" x="742" y="154">配置后用一条只读命令验证身份与区域</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">定标签与资源组</text><text class="dg-ts" text-anchor="start" x="742" y="314">所有实验资源打 sec-lab，归入同一资源组</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">写清理清单</text><text class="dg-ts" text-anchor="start" x="742" y="474">做完一个记一个，系列结束按标签逐个确认释放</text></g>
</svg>
<figcaption>图 1：实验环境的红线与绿灯。左边每一条都是真实踩过的坑，右边是这套系列统一采用的做法。</figcaption>
</figure>

### 第一步：专用账号与预算告警

控制台路线：费用中心 → 预算管理 → 创建预算，选「月度预算」，金额填 **10 元**（够跑完整个系列还有余），勾上实际支出达到 50% / 80% / 100% 时通知。再把手机和邮箱都绑上。

设这个不是为了省钱。是让你对花钱这件事有感知——云上误操作最常见的后果不是数据泄露，是账单爆炸，而且往往隔一个月才发现。

如果你已经有第二个阿里云账号，直接用它；没有的话另开一个，别在主账号里划个资源组凑合——主账号的权限边界和资源组不在一个层面。

### 第二步：建一个 RAM 实验用户

控制台路线：RAM 控制台 → 用户 → 创建用户，勾「控制台访问」和「使用永久 AccessKey 访问」（后者只在实验账号里用，生产别开）。权限先给 `ReadOnlyAccess`，后面哪篇要动手改配置，再单独加那一项权限。

创建完立刻做两件事：给这个用户绑 MFA，把 AK 存进本地的凭据管理器而不是写进任何代码文件。

CLI 路线验证（装好 CLI 后回来跑）：

```bash
aliyun configure set --profile sec-lab --region cn-hangzhou
aliyun ram ListUsers --profile sec-lab
```

预期输出里能看到你刚建的用户名。如果报 `Forbidden.RAM`，说明权限没给够或 profile 指错了账号——这时候先别急着加权限，用 `aliyun configure get --profile sec-lab` 确认当前用的是实验账号。

### 第三步：开 ActionTrail 并送到独立账号

控制台路线：ActionTrail 控制台 → 跟踪 → 创建跟踪，区域选「全部区域」，事件类型把「管理事件」和「读取事件」都勾上（读事件会产生额外费用，实验账号里量很小），投递到 **另一个账号** 的 OSS 桶。

为什么要另一个账号？因为如果日志和被审计的账号是同一个，能改配置的人往往也能删日志。第 9 篇会把这个道理展开讲，这里先照做。

验证命令：

```bash
aliyun actiontrail DescribeTrails --profile sec-lab
```

能看到刚建的跟踪、区域范围是 `All`、投递的 OSS 桶名，就对了。

### 第四步：装 CLI 与 ossutil，跑通第一条只读命令

macOS 下用 Homebrew 最快：

```bash
brew install aliyun-cli
aliyun configure --profile sec-lab
# 依次填入实验用户的 AccessKey ID、Secret、默认区域 cn-hangzhou
```

`ossutil` 单独装，配置时同样用实验用户的 AK：

```bash
ossutil config
ossutil ls
```

`ossutil ls` 能列出桶（哪怕是空的）就说明通了。然后跑一条能拿到真实数据的只读命令：

```bash
aliyun ecs DescribeRegions --profile sec-lab
```

返回一长串区域 JSON，说明身份、网络、CLI 配置三项都正常。工具本身不用记，[云安全助手](/tools/security/cloud-security-assistant) 的「工具与命令速查」里按模块存着这些命令。

### 第五步：标签与资源组

控制台路线：资源管理 → 资源组 → 创建资源组，名字用 `sec-lab`。之后每建一个实验资源，都打上标签 `env:sec-lab` 并归入这个资源组。

这条看着琐碎，但它决定了你能不能干净地收尾。云上资源散在各个服务里，光靠"我记得建过什么"是不够的。

### 第六步：写一份清理清单

建一个本地文本文件，每做完一个实验就记一行：日期、实验编号、资源类型、资源 ID、是否已释放。系列最后一节会带你按标签批量核对。

如果嫌手动麻烦，可以先跑一条列出命令看看当前实验账号里都开了什么：

```bash
aliyun ecs DescribeInstances --profile sec-lab \
  --query "Instances.Instance[].{Id:InstanceId,Name:InstanceName,Status:Status}" --output table
```

**只列出，不要在这里直接接删除命令。** 删除一律回到控制台逐个确认——这是刻意的摩擦，防止手滑。

## 三条最常见的 CLI 报错

第一次配 `aliyun` CLI，基本都会在这三条上卡一下。提前知道报错是什么意思，能省不少时间。

`InvalidAccessKeyId`：九成是 profile 指错了账号。跑 `aliyun configure get --profile sec-lab` 看当前的 AK ID 是不是实验用户的，别急着重新生成密钥。如果确实用错了主账号 AK，立刻去 RAM 控制台把它禁用。

`Forbidden.RAM`：身份对了但权限不够。第 2 篇给实验用户的权限是 `ReadOnlyAccess`，所以 `DescribeInstances` 能跑、`CreateInstance` 会拒绝，这是设计好的。后面哪篇要写操作，我会明确告诉你加哪条权限。

`InvalidRegionId` 或查出来是空的：区域选错了。阿里云的资源按区域隔离，cn-hangzhou 创建的 ECS 在 cn-shanghai 查不到。每条命令都显式带 `--region`，或者确认 profile 的默认区域设对了。

还有一条不是报错但更该警惕：命令返回成功，却是另一个账号的数据。这就是为什么第 4 篇把 `aliyun sts GetCallerIdentity` 列成每次变更前必跑的动作。把这条命令当成你的「确认键」，比任何记忆都可靠。

## 验收清单

搭完后逐项核对，全部打勾再进入第 3 篇：

- [ ] 实验账号与生产账号完全分离，没有复用任何生产密钥
- [ ] 月度预算 10 元已生效，通知方式已验证能收到
- [ ] RAM 实验用户已创建，MFA 已绑定，权限从 `ReadOnlyAccess` 起步
- [ ] ActionTrail 覆盖全部区域，日志投递到另一个账号的 OSS 桶
- [ ] `aliyun ram ListUsers` 与 `aliyun ecs DescribeRegions` 都能正常返回
- [ ] `ossutil ls` 能正常执行
- [ ] `sec-lab` 资源组与 `env:sec-lab` 标签约定已确定
- [ ] 本地清理清单文件已建好

## 常见问题（FAQ）

**Q：没有第二个阿里云账号，能用主账号划个资源组代替吗？**
能跑通大部分实验，但不推荐。资源组隔离的是"组织方式"，不是权限和账单；一次误操作照样影响同账号下的生产资源。如果暂时不方便开新账号，至少把预算告警和资源组先做上，然后尽快补一个。

**Q：实验要花多少钱？**
这套环境本身几乎不花钱：ActionTrail 的读事件有少量费用，OSS 存日志按量计费，都是几分钱到几毛钱的量级。后面需要建 ECS 的篇目我会明确标注，并给出"用最小规格 + 做完立刻释放"的做法。

**Q：为什么 AK 不让写进配置文件？**
因为这是第 4 篇的核心案例之一。你先养成习惯：凭据放在本地凭据管理器或环境变量里，代码仓库里只放占位符。后面讲 AK 泄露响应时，这个习惯能省掉一整晚的返工。

**Q：CLI 报 `InvalidAccessKeyId` 怎么办？**
九成是 profile 指错账号了。先 `aliyun configure get --profile sec-lab` 看当前的 AK ID 是不是实验用户的；确认后再检查 AK 是否被禁用或轮换过。别急着重试，重试只会把失败记录写进审计日志。

**Q：ActionTrail 的读事件要额外收费，能不开吗？**
能，但第 9 篇的告警实验会少一半素材。实验账号里读事件量很小，建议开着；如果你在预算上很敏感，可以先只开管理事件，到第 9 篇再临时补开。

**Q：这套环境能长期保留吗？**
建议用完就清。实验账号放久了会变成另一个负担：忘了的资源、过期的 AK、没人看的日志。每篇做完按清单过一遍，最后统一清一次。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：命令速查与加固清单，实验时随手查
- 系列第 1 篇：[云安全到底是什么，这十篇怎么走](/tutorials/cloud-security-assistant)
- 下一篇：[我到底有哪些资产：账号、资源清单与公网暴露面](/tutorials/aliyun-cloud-assets)

环境搭好之后，第一篇实操就从"看清自己有什么"开始。
