---
title: '阿里云安全从零到实战（九）：ActionTrail、SLS 与检测告警，把日志变成发现能力'
toolId: 'aliyun-cloud-detection'
category: 'security'
description: '云安全系列第九篇：从一次密钥泄露三天才被发现讲起，讲清 ActionTrail 全量跟踪、送独立日志账号长期留存、接入 SLS 字段解析、把异常登录与公网变更写成检测规则、配告警通道并降噪，最后用演练让规则持续有效'
keywords: [阿里云ActionTrail, SLS日志服务, 云安全检测, 检测告警规则, 独立日志账号, 异常登录检测, 安全运营]
author: 开发工具箱
date: 2026-11-20
updated: 2026-11-20
phase: 1
relatedTools: [cloud-security-assistant, system-log-analyzer, emergency-response, windows-event-id]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-iam, aliyun-cloud-incident-response]
---

## 密钥泄露了三天，没人知道

有次帮一个团队做复盘，时间线拿出来大家都愣了：一把 RAM AK 被提交到公开仓库，大约十分钟后就被人拿去调 `DescribeInstances`，接着开了台按量 ECS 准备挖矿。从泄密到发现，中间隔了三天。最后发现它的方式也很偶然——有人看账单多出几百块，才倒查回去。

问题不是没有日志。ActionTrail 默认就是开的，控制台里能查到每一条调用。问题是没人看，也没有任何一条规则会在异常发生时主动告诉他。日志躺在那里，等于监控摄像头录了像但从没人回看。

这一篇讲的就是怎么把「事后能查」升级成「事中发现」。核心是三件事：把日志收全、收稳，把关键行为写成规则，把规则接到能叫醒人的通道上。

## 先分清楚三样东西

很多人把 ActionTrail、SLS、告警混着说，其实它们管的不是一层：

| 组件 | 管什么 | 不管什么 |
|---|---|---|
| ActionTrail | 记录「谁在什么时候调了哪个 API」的管理事件与读事件 | 不做实时分析，不负责长期保存的策略 |
| SLS 日志服务 | 采集、存储、检索、分析日志，跑 SQL 统计 | 不决定云账号里产生哪些事件 |
| 检测规则与告警 | 在日志上匹配异常模式，命中后通知人 | 不阻止操作，它是发现不是拦截 |

一句话串起来：ActionTrail 负责「记下来」，SLS 负责「存得下、查得动」，规则与告警负责「叫醒人」。任何一层缺了，检测能力都是零。

## 六步把检测搭起来

排查和建设都按这六步走，前两步是把数据底子打好，后四步是在数据上做文章：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"开全 ActionTrail 跟踪","d":"ActionTrail 默认有跟踪，但默认只记管理事件。真正的检测需要管理事件和读事件都要——攻击者查询资源、列举密钥这些动作都属于读事件，只看管理事件会漏掉最早期的侦察行为。先把事件类型开全。","k":["检查跟踪的事件类型是否同时包含管理事件与读事件","确认跟踪区域选择全部区域，别漏掉新开的地域","核对跟踪状态是开启，不是被谁停用后没人发现"]},{"t":"送独立日志账号长期留存","d":"日志留在被监控的账号里，等于把账本放在贼家里。攻击者拿到高权限后的第一件事往往是删日志、停跟踪。把日志投递到另一个独立账号的 OSS 桶或 SLS 项目，并开启对象锁定与版本控制，让源账号改不了、删不掉。","k":["把日志投递目标设为独立日志账号，源账号只有写入权","对 OSS 桶开启版本控制与对象锁定，设定保留期","验证源账号确实无法删除投递过去的日志"]},{"t":"接入 SLS 并解析字段","d":"原始事件是 JSON，直接看很难发现规律。把它接入 SLS，把 eventName、userIdentity、sourceIPAddress、errorCode 这些字段拆出来建索引，才能按身份、来源 IP、事件名做统计。字段拆不好，后面的规则就写不动。","k":["把 ActionTrail 事件投递到 SLS 的专用 Logstore","为 eventName、sourceIPAddress、userIdentity 等字段建索引","抽样几条事件，确认字段解析正确没有丢"]},{"t":"定义检测规则","d":"规则不是越多越好，先写覆盖真实事故路径的几条：异常地点或 IP 登录、控制台短时间内大量失败调用、RAM AK 被新 IP 使用、安全组或公网入口被修改、关闭审计或删除跟踪。每条规则对应图 1 里的一条攻击环节。","k":["从异常登录、凭据滥用、边界变更、审计被关四类写起","每条规则明确命中条件和误报来源，先写审计模式","给规则关联到具体事件名和字段，别写模糊关键词"]},{"t":"配置告警通道与降噪","d":"规则命中后要能叫醒人。告警接到钉钉、短信或电话，按严重程度分级。更重要的是降噪——一条规则如果每天误报几十次，很快就会被全员屏蔽，等于没有。宁可先少几条精准规则，也不要一堆噪音。","k":["按 P0/P1/P2 分级，P0 走电话，低级别走群消息","给高频误报加白名单或阈值，控制每天的告警量","设告警去重与沉默期，避免同一件事刷屏"]},{"t":"演练与常态化","d":"规则上线不代表有效。定期用受控的方式制造一次可识别的动作——比如在实验账号用新 IP 调一次敏感 API——看有没有告警、有没有人响应。检测能力要靠演练验证，也要靠复盘迭代。","k":["在实验账号制造测试事件，验证端到端能收到告警","记录每次真实告警的处置过程，回答是否及时发现","每季度回看规则命中与漏报，增补或下线规则"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="云上检测告警体系建设的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 收全与存稳</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 发现与响应</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">开全 ActionTrail 跟踪</text><text class="dg-ts" text-anchor="start" x="132" y="154">管理事件 + 读事件，全部区域</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">送独立日志账号留存</text><text class="dg-ts" text-anchor="start" x="132" y="314">对象锁定，源账号删不掉</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">接入 SLS 解析字段</text><text class="dg-ts" text-anchor="start" x="132" y="474">拆出 eventName · IP · 身份</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box-w" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">定义检测规则</text><text class="dg-ts" text-anchor="start" x="742" y="154">异常登录 · 凭据 · 边界 · 审计</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">配告警通道与降噪</text><text class="dg-ts" text-anchor="start" x="742" y="314">分级通知，先精准再增量</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">演练与常态化</text><text class="dg-ts" text-anchor="start" x="742" y="474">造测试事件，验证能发现</text></g>
</svg>
<figcaption>图 1：云上检测告警的六步建设。前两步决定日志够不够全、够不够稳，后四步决定能不能在事中发现。点上面的「播放」看流程。</figcaption>
</figure>

## 没有检测能力和有检测能力，差在哪

同一件事——一把 AK 被拿去开矿山——两种环境下的走向完全不同：

<figure class="dg-figure" data-routes='["没有检测：靠账单和运气","有检测：分钟级发现"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="无检测与有检测两种情况下同一安全事件的走向对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="78">没有检测：靠账单和运气</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">AK 泄露后几分钟就被滥用</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">日志记了，但没有规则去看</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">攻击者有充足时间横向、开矿</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">三天后有人看账单才倒查</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">取证时日志可能已被删除</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">有检测：分钟级发现</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">新 IP 用 AK，规则立刻命中</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">告警到手机上，有人被叫醒</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">第一时间禁用密钥、收入口</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">日志在独立账号，删不掉</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">损失停在起步阶段</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">检测不改变攻击是否发生，它决定发现得有多早</text>
<text class="dg-ts" x="410" y="332">早发现一小时，处置难度可能差一个数量级</text>
</g>
</svg>
<figcaption>图 2：有无检测能力的差别。攻击本身没变，变的是从发生到发现的时间——这个时间决定损失量级。</figcaption>
</figure>

## 动手实验：搭一条能告警的规则

在实验账号做，别拿生产练。

### 1. 确认跟踪开了没有

```bash
aliyun actiontrail DescribeTrails --profile sec-lab
```

看返回的 `EventRW` 是不是 `All`。如果是 `Write`，说明只记了管理事件，读事件没开——这正是最常见的缺口。区域范围也要确认是多少个地域，别只开了一个。

### 2. 查一段事件，确认数据在

```bash
aliyun actiontrail LookupEvents \
  --StartTime 2026-11-20T00:00:00Z \
  --EndTime 2026-11-20T23:59:59Z \
  --profile sec-lab
```

先在控制台随手做几个动作——改一下安全组描述、查一下 ECS——再跑这条命令，看能不能查到刚才的操作。查得到，说明数据链路是通的。查不到，先别谈规则。

### 3. 把日志送到独立账号

控制台路线：ActionTrail → 跟踪 → 新建跟踪，事件类型选「全部事件」，区域选「全部区域」，投递到另一个账号的 OSS 桶或 SLS 项目。那个独立账号里，只给源账号写入权限，不开删除权限。

关键是验证：切到源账号，试着删一条投递过去的日志。删不掉，才算真的隔离了。

### 4. 在 SLS 里写一条查询

日志进 SLS 后，先跑一条统计，看看哪个事件名最多：

```sql
* | select eventName, count(*) as cnt group by eventName order by cnt desc limit 20
```

再写一条「找异常来源 IP」的查询：

```sql
* | select sourceIPAddress, count(*) as cnt
  where eventName = 'ConsoleLogin'
  group by sourceIPAddress order by cnt desc
```

能跑出结果，字段拆分就没问题。字段没拆好的话，这里会查不出东西——回到索引配置再看一遍。

### 5. 把查询变成告警

在 SLS 的告警配置里，把上面那条查询设成定时执行，条件是「结果里出现非白名单 IP」或「失败登录次数超过阈值」。通知渠道接一个你能真正收到的——钉钉群、短信都行，P0 级别的接电话。

先别设太多规则。一两条精准的，比十条天天误报的强。

### 6. 造个事件验证

用实验 RAM 用户从一个没用过的 IP（比如手机热点）登录一次控制台，看多久收到告警。收不到，沿着「跟踪 → 投递 → SLS 查询 → 告警」这条链逐段查是哪一环断了。

这个演练值得每季度做一次。规则写完后没人验证，往往等真出事才发现它早就不工作了。

## 告警降噪比写规则更难

有个团队一开始写二十多条规则，热热闹闹上线，两周后全员把告警群设成免打扰。原因很实在：一条「控制台登录失败」的规则，把每个人输错密码都算进去，一天能响几十次。真告警混在里面，没人分得清。

后来他们做了三件事：给每个人的常用 IP 段加白名单；把失败次数阈值从 1 提到 5；把告警按严重度分级，只有 P0 才电话通知。告警量降下来之后，规则才真正开始起作用。

写规则是技术活，降噪是对业务的理解。得知道哪些动作是真的异常，哪些只是人嘛。这条没有通用答案，只能一条一条地跟业务磨。

另一个坑是告警没人认领。规则命中了、通知发了，但没有明确的响应人，告警就烂在群里。每条规则最好都有一个负责人，以及命中之后的标准动作——是禁用密钥，还是先核实。这些问题不回答，告警就等于白响。

## 优先级

- 审计没开全、日志留在被监控账号里，先处理。这是地基。
- AK 被新 IP 使用、异常地点登录，优先做成规则。这是最常见的事故起点。
- 安全组、公网入口被修改，做成规则。这是边界变更的直接信号。
- 关闭跟踪、删除日志这类动作，单独设最高优先级告警。攻击者想藏痕迹，这就是信号。
- 告警量失控时，先降噪再加规则。一条没人看的告警不如没有。

第 8 篇讲过 `kubectl config current-context` 那个教训——这里等价的动作是确认你配告警的账号、区域、日志项目是对的。配置写到别的账号上，一切白搭。

## 验收清单

- [ ] ActionTrail 跟踪覆盖全部区域，管理事件和读事件都开
- [ ] 日志投递到独立账号，源账号无删除权限
- [ ] 投递目标开了版本控制或对象锁定，保留期明确
- [ ] SLS 里关键字段已建索引，抽样查询能跑出结果
- [ ] 至少有两条检测规则，命中条件和误报来源都写清楚
- [ ] 告警分级，P0 有电话通知，有明确响应人
- [ ] 做端到端演练，验证从事件发生到收到告警的链路通畅
- [ ] 告警量在可承受范围，没有设成免打扰

## 常见问题（FAQ）

**Q：ActionTrail 不是免费的吗，为什么还要开 SLS？**
ActionTrail 的跟踪本身有免费额度，管理事件默认可查一段时间。问题在于检索能力和留存策略——真要按字段统计、跑规则、长期保存，SLS 更合适。它俩不是二选一，是分工。

**Q：日志投到独立账号，会不会查起来不方便？**
一开始是麻烦一点，得切账号。但正是这份麻烦挡住了攻击者删日志。你可以给运维配一个只读角色跨账号查询，方便和不安全之间是有中间方案的。

**Q：读事件也要记吗，量不是很大？**
读事件量确实比管理事件大，但它记录了「谁看过什么」。攻击者列举资源、翻配置的动作全在读事件里，这是最早期的信号。省掉它，你就只能等对方开始动手才看见。

**Q：规则写了但一直是零命中，是不是写错了？**
不一定，也可能是真没发生。但更靠谱的做法是主动造一次测试事件——用实验账号触发一次你希望被检测的动作。能命中，说明规则活着；不能，就顺着链路查。零命中不等于健康。

**Q：告警太多已经被屏蔽了，怎么救？**
先停掉误报最凶的那几条，别一下全关。把高频误报加白名单或提阈值，只留真正有用的。宁可少几条精准的，也别让团队对告警麻木。麻木比漏报更危险。

**Q：这条规则要不要接自动处置？**
从告警开始，别一上来就自动封禁。信任一条规则要先看它误报率。跑一段时间确认准了，再考虑对最确定的场景做自动化——而且要有回滚开关。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：检测与加固模块的检查点
- [系统日志分析器](/tutorials/system-log-analyzer)：拿到告警之后，怎么沿日志往下查
- 系列第 4 篇：[RAM 才是新边界，子账号、角色、策略与 AK](/tutorials/aliyun-cloud-iam)

下一篇是第 10 篇，也是这个系列的最后一篇：把这些检测能力和前面九篇的发现、修复串成一套云上应急响应流程。真出事的时候，前面搭的东西能不能兜住，就看那一篇了。
