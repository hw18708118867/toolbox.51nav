---
title: '阿里云安全从零到实战（七）：OSS 桶、RDS、快照与 KMS，数据是怎么露出去的'
toolId: 'aliyun-cloud-data'
category: 'security'
description: '云安全系列第七篇：从一句「公共读方便前端取文件」讲起，梳理 OSS 桶权限、RDS 公网访问、快照共享与 KMS 密钥轮换的数据安全问题，用匿名 curl 做可复现的验证实验，并给出收敛步骤与验收清单'
keywords: [阿里云OSS, 公共读, Bucket Policy, RDS公网, 快照共享, KMS, 数据加密, 备份保护, 授权评估]
author: 开发工具箱
date: 2026-11-19
updated: 2026-11-19
phase: 1
relatedTools: [cloud-security-assistant, password-gen]
relatedTutorials: [cloud-security-assistant, aliyun-cloud-network, aliyun-cloud-compute]
---

## 「公共读方便前端取文件」

一个内部用的 OSS 桶，权限设的是公共读。问当初为什么这么配，答案是"前端直接取文件方便"。

这话我听过好几次。问题是，公共读的意思不是"你的前端能读"，是"任何拿到 URL 的人都能读"。而且 URL 会出现在日志、Referer、分享链接、爬虫索引里，你很难收回。

数据这一层的问题大多不是技术漏洞，就是几个开关的位置不对。这篇把 OSS、RDS、快照、KMS 四类开关过一遍，最后做一个能亲眼看到结果的实验。

## 四类数据资产，各自要看什么

| 资产 | 要检查的开关 | 配错的后果 |
|---|---|---|
| OSS 桶 | ACL、Bucket Policy、公共访问块、版本控制 | 文件被匿名下载，甚至被覆盖 |
| RDS | 公网地址、白名单、SSL、备份保留 | 数据库直接暴露，备份可被删 |
| 云盘快照 | 共享范围、加密 | 快照被共享到别的账号，等于整盘数据外流 |
| KMS 密钥 | 轮换周期、使用范围、删除保护 | 密钥长期不换，或误删导致数据不可恢复 |

再加一项经常漏掉的：Bucket Policy 和 ACL 是两套东西。ACL 设成私有，但 Bucket Policy 里有一条 `Allow` 给 `*`，结果还是公共可读。查的时候两边都要看。

排查顺序：

<figure class="dg-figure" data-interval="2100" data-steps='[{"t":"列出数据资产","d":"把账号里的 OSS 桶、RDS 实例、快照列出来，记下区域。数据资产的盘点是数据安全的起点：不知道有哪些桶、哪些库，就谈不上保护。区域信息尤其重要，跨区域遗漏是常见盲点。","k":["导出所有 OSS 桶、RDS 实例、快照的清单","记录每个资产的区域、创建时间和访问方式","标记存放敏感数据的资产，优先排查"]},{"t":"查桶权限","d":"ACL、Bucket Policy、公共访问块三个地方一起看，别只看一处。OSS 的公共访问可能来自任何一层：桶 ACL 设为公共读写、Policy 里写了允许匿名、或者公共访问块没开。三处都查才能确认桶真的私有。","k":["检查桶 ACL，确认不是 public-read 或 public-read-write","展开 Bucket Policy，找 Principal 为 * 的授权","开启 Block Public Access，防止误操作重新放开"]},{"t":"查数据库入口","d":"RDS 有没有公网地址，白名单里有没有 0.0.0.0/0。数据库直接暴露公网是数据泄露的高发原因。即使有密码，公网入口也意味着要承受持续的爆破和 0day 扫描。","k":["确认 RDS 没有分配公网地址，或公网地址已释放","检查白名单，把 0.0.0.0/0 收敛到具体 IP 段","确认数据库账号没有弱口令并开启了 SSL"]},{"t":"查快照共享","d":"快照是不是共享给了外部账号，有没有加密。快照是数据的完整副本，共享给陌生账号等于把数据送出去。未加密的快照一旦被创建者以外的人访问，数据直接可用。","k":["列出所有快照的共享账号，确认没有外部 UID","检查快照是否加密，未加密的重新创建加密副本","删除不再需要的旧快照，减少数据暴露面"]},{"t":"收敛权限","d":"公共桶改私有，公网数据库移入私网，快照共享收回。前面发现的问题在这一步集中修复。数据类改动影响面大，改之前要确认业务依赖，改之后要验证应用还能正常读写。","k":["把公共桶 ACL 改私有，并开启公共访问块","把公网数据库迁到 VPC 内，应用走内网地址","收回快照的外部共享，确认只有本账号可见"]},{"t":"验证与备份","d":"改完用匿名请求验证，确认备份还在且开了删除保护。权限收紧后最容易出的问题是把正常访问也挡住了。用匿名请求验证桶确实私有，同时确认数据本身还在、备份没丢。","k":["用无凭据的 curl 请求访问桶，确认返回 403","确认业务应用仍能正常读写数据，没有报错","检查备份策略和删除保护，确保数据可恢复"]}]'>
<svg viewBox="0 0 1260 620" role="img" aria-label="阿里云数据安全排查的六个步骤" text-anchor="middle" dominant-baseline="central">
<defs><marker id="f1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker><marker id="f1p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-primary);fill-opacity:.85"/></marker><marker id="f1a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" style="fill:var(--color-accent);fill-opacity:.85"/></marker></defs>
<g class="dg-zone"><rect x="30" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="52" y="78">流程上半段 · 看清与保全</text><rect x="640" y="50" width="560" height="520" rx="14"/><text class="dg-zone-t" x="662" y="78">流程下半段 · 处置与收口</text></g>
<g data-step="1" data-flow="1"><path class="dg-line" d="M250,205 V255" marker-end="url(#f1)"/></g>
<g data-step="2" data-flow="1"><path class="dg-line" d="M250,365 V415" marker-end="url(#f1)"/></g>
<g data-step="3" data-flow="1"><path class="dg-line-a" d="M550,470 C630,470 630,150 660,150" marker-end="url(#f1a)"/></g>
<g data-step="4" data-flow="1"><path class="dg-line" d="M860,205 V255" marker-end="url(#f1)"/></g>
<g data-step="5" data-flow="1"><path class="dg-line-p" d="M860,365 V415" marker-end="url(#f1p)"/></g>
<g class="dg-pop" data-step="0"><rect class="dg-box-p" x="60" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="141" r="16"/><text class="dg-op" x="96" y="141">1</text><text class="dg-tb" text-anchor="start" x="132" y="130">列出数据资产</text><text class="dg-ts" text-anchor="start" x="132" y="154">OSS 桶 · RDS 实例 · 云盘快照</text></g>
<g class="dg-pop" data-step="1"><rect class="dg-box" x="60" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="301" r="16"/><text class="dg-op" x="96" y="301">2</text><text class="dg-tb" text-anchor="start" x="132" y="290">查桶权限</text><text class="dg-ts" text-anchor="start" x="132" y="314">ACL · Bucket Policy · 公共访问块，三处一起看</text></g>
<g class="dg-pop" data-step="2"><rect class="dg-box" x="60" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="96" cy="461" r="16"/><text class="dg-op" x="96" y="461">3</text><text class="dg-tb" text-anchor="start" x="132" y="450">查数据库入口</text><text class="dg-ts" text-anchor="start" x="132" y="474">公网地址 · 白名单 · SSL</text></g>
<g class="dg-pop" data-step="3"><rect class="dg-box" x="670" y="105" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="141" r="16"/><text class="dg-op" x="706" y="141">4</text><text class="dg-tb" text-anchor="start" x="742" y="130">查快照共享</text><text class="dg-ts" text-anchor="start" x="742" y="154">共享给谁了，有没有加密</text></g>
<g class="dg-pop" data-step="4"><rect class="dg-box-w" x="670" y="265" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="301" r="16"/><text class="dg-op" x="706" y="301">5</text><text class="dg-tb" text-anchor="start" x="742" y="290">收敛权限</text><text class="dg-ts" text-anchor="start" x="742" y="314">公共桶改私有 · 数据库移私网 · 快照收回共享</text></g>
<g class="dg-pop" data-step="5"><rect class="dg-box-g" x="670" y="425" width="500" height="72" rx="11"/><circle class="dg-xor" cx="706" cy="461" r="16"/><text class="dg-op" x="706" y="461">✓</text><text class="dg-tb" text-anchor="start" x="742" y="450">验证与备份</text><text class="dg-ts" text-anchor="start" x="742" y="474">匿名请求看结果，备份开着删除保护</text></g>
</svg>
<figcaption>图 1：数据资产的六步排查。桶权限那一步要同时看三个地方，只看 ACL 很容易漏掉 Bucket Policy 里的 Allow。点上面的「播放」看流程。</figcaption>
</figure>

## 公共读和私有，差别就一个 HTTP 状态码

数据类问题里，最值得亲手做一次的实验就是这个。不需要任何工具，一条 `curl` 就够。

<figure class="dg-figure" data-routes='["公共读","私有 + 临时授权"]'>
<svg viewBox="0 0 820 370" role="img" aria-label="OSS 桶公共读与私有配置下匿名请求结果的对照" text-anchor="middle" dominant-baseline="central">
<defs><marker id="m2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".55"/></marker></defs>
<g data-route="a">
<rect class="dg-box-w" x="24" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="204" y="80">公共读</text>
<text class="dg-ts" x="44" y="112" text-anchor="start">匿名 curl 返回 200，内容直接可读</text>
<text class="dg-ts" x="44" y="136" text-anchor="start">URL 出现在日志、Referer、分享链接里</text>
<text class="dg-ts" x="44" y="160" text-anchor="start">搜索引擎可能已经索引了文件</text>
<text class="dg-ts" x="44" y="184" text-anchor="start">如果还是公共写，文件能被替换</text>
<text class="dg-ts" x="44" y="216" text-anchor="start">"方便前端"不等于"方便所有人"</text>
</g>
<g data-route="b">
<rect class="dg-box-p" x="436" y="50" width="360" height="210" rx="10"/>
<text class="dg-tb" x="616" y="80">私有 + 临时授权</text>
<text class="dg-ts" x="456" y="112" text-anchor="start">匿名 curl 返回 403</text>
<text class="dg-ts" x="456" y="136" text-anchor="start">前端通过服务端签发的临时 URL 取文件</text>
<text class="dg-ts" x="456" y="160" text-anchor="start">URL 有过期时间，泄露窗口有限</text>
<text class="dg-ts" x="456" y="184" text-anchor="start">版本控制能救回被覆盖的文件</text>
<text class="dg-ts" x="456" y="216" text-anchor="start">前端要多一次请求，代价很小</text>
</g>
<g data-route-flow="a"><path class="dg-line" d="M204,260 V292" marker-end="url(#m2)"/></g>
<g data-route-flow="b"><path class="dg-line" d="M616,260 V292" marker-end="url(#m2)"/></g>
<g>
<rect class="dg-box-g" x="170" y="296" width="480" height="44" rx="9"/>
<text class="dg-tb" x="410" y="314">改完一定要用匿名请求验证，别只看控制台</text>
<text class="dg-ts" x="410" y="332">200 变 403，才是真的改好了</text>
</g>
</svg>
<figcaption>图 2：公共读与私有加临时授权的行为差别。200 变 403 是这个实验里最有说服力的结果。</figcaption>
</figure>

## 动手实验：把桶改成私有，并亲眼看它变 403

全程在实验账号。这一步会产生几分钱的费用。

### 1. 建桶、传一个测试文件

控制台路线：OSS 控制台 → Bucket → 创建，区域选 `cn-hangzhou`，读写权限**先故意选公共读**，名字随便起个带 `sec-lab` 的。传一个文本文件上去，比如 `test.txt`，内容写什么都行。

CLI 路线：

```bash
ossutil mb oss://<你的桶名> --profile sec-lab
echo "sec-lab test" > /tmp/test.txt
ossutil cp /tmp/test.txt oss://<你的桶名>/test.txt
```

`ossutil mb` 建出来的桶默认私有，你可以在控制台把 ACL 改成公共读，或者用 `ossutil set-acl oss://<桶名> public-read`。

### 2. 匿名请求验证

```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  https://<你的桶名>.oss-cn-hangzhou.aliyuncs.com/test.txt
```

返回 `200`。这就是"任何人拿到 URL 都能读"的直接证据。注意这条命令没带任何凭据。

### 3. 改成私有

控制台路线：OSS 控制台 → 桶 → 权限管理 → 读写权限 → 私有。

```bash
ossutil set-acl oss://<你的桶名> private
```

### 4. 再验一次

重跑第 2 步的 `curl`。返回 `403` 就对了。**这一步别跳过**，控制台显示"私有"不等于实际生效——Bucket Policy 里如果还留着一条 Allow，可能还是能读。

### 5. 把 Bucket Policy 也看一遍

控制台 → 权限管理 → Bucket Policy，检查有没有 Principal 写 `*` 的条目。有就删掉，或者收窄到具体的 RAM 用户/角色。

### 6. 收尾

按第 2 篇的清单把这个桶和文件记上，实验结束一并删除。别让一个故意设成公共读的桶留在账号里过夜。

## 其它三类资产的检查

**RDS**。控制台 → RDS 实例 → 连接信息，看有没有公网地址。有就问一句"谁在用"；多数情况下答案是没有人，直接关掉。白名单里出现 `0.0.0.0/0` 的一并处理。

```bash
aliyun rds DescribeDBInstances --profile sec-lab \
  --query "Items.DBInstance[].{Id:DBInstanceId,Class:DBInstanceClass,Region:RegionId}" --output table
```

**快照**。ECS 控制台 → 存储与快照 → 快照，看"共享状态"。共享给外部账号的快照等于把整块盘交出去，除非有明确业务理由，否则收回。同时确认快照是加密的。

**KMS**。密钥管理控制台 → 密钥，看创建时间和轮换配置。用了很久没换的密钥排进计划；重要的密钥打开删除保护——误删的后果是数据永久不可读，不是"再建一把就行"。

## 备份开着，不等于能恢复

有次做数据治理，发现一个 RDS 实例的自动备份开着、保留七天，看着挺规范。让人试着恢复一下，才发现备份文件早上被人手动删过——那个账号有删除权限，没人管。

从那以后我做数据检查会多问一句：备份能不能真的恢复。答案藏在三个地方：保留期、删除保护、以及谁有权限删。

控制台路线：RDS 实例 → 备份恢复，看自动备份是否开启、保留多少天，再逐个看备份集状态。OSS 那边把版本控制打开，被覆盖的对象能找回来。

还有一件容易省掉的事：恢复演练。挑一个不重要的备份，恢复到临时实例或临时目录，看文件能不能打开。没演练过的备份只能算"可能存在"，不能算"可用"。

见过最离谱的一次是备份任务跑了半年，日志全显示成功，实际写到目录不存在的地方。演练时发现，幸好没等到真出事。

## 优先级

- 公共读写桶，先处理。公共读其次。
- RDS 公网地址 + 白名单 `0.0.0.0/0`，先处理。
- 快照共享给外部账号，先处理。
- 备份没开删除保护、保留期太短，本周处理。
- 密钥轮换周期过长，排期处理。

公共服务账号的临时 URL 签发要放到服务端做——把签名逻辑放前端，等同于把私钥放前端。

## 验收清单

- [ ] 实验中匿名 curl 从 200 变成 403，输出留了档
- [ ] 所有桶的 ACL 和 Bucket Policy 都查过，不只是看 ACL
- [ ] RDS 公网地址与白名单查过，不需要的已关闭
- [ ] 快照共享范围查过，外部共享已收回
- [ ] 重要备份开了删除保护，保留期符合业务要求
- [ ] KMS 密钥轮换状态查过
- [ ] 实验用的桶和文件已记进清理清单

## 常见问题（FAQ）

**Q：改成私有后前端取不到文件了怎么办？**
正常。让服务端用 STS 或 OSS 的临时 URL 签发能力生成一个有时效的 URL 给前端。多一次请求，换来的是可控的泄露窗口。

**Q：公共读但里面只是公开资料，还需要改吗？**
看你是否能接受"任何人都能列目录、都能引用直链、流量全算你的"。如果都能接受，放着也行；多数时候不能。

**Q：ACL 私有但 Bucket Policy 有 Allow，到底哪个生效？**
两边是叠加的，任一处放开就能访问。所以必须两处都看。这也是为什么实验里我坚持用匿名 curl 验证，而不是只看控制台状态。

**Q：RDS 关了公网就连不上了吗？**
同 VPC 内的 ECS 走内网地址照常连。只有你自己的电脑直连会断——用堡垒机或者 VPN 进去。

**Q：快照加密会影响恢复吗？**
不影响，有权限的账号正常恢复。但密钥丢了就真恢复不了，所以删除保护要开。

**Q：实验花多少钱？**
一个最小桶 + 一个文本文件 + 几次请求，几分钱量级。做完记得删。

## 相关工具与下一篇

- [云安全助手](/tools/security/cloud-security-assistant)：数据与密钥的检查点、多平台命令与加固清单
- 系列第 6 篇：[ECS 与实例元数据，本机才看得见的边界](/tutorials/aliyun-cloud-compute)
- 下一篇：[ACK 容器与特权 Pod](/tutorials/aliyun-cloud-k8s)

数据这块做完，还剩容器。容器里最容易出事的，是把宿主机当成可信邻居。
