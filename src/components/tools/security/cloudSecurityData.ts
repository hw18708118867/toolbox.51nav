// 云安全助手数据：通用视角（AWS / Azure / GCP / 阿里云 / 腾讯云 + Kubernetes）
// 定位：防御为主 + 检查点。所有「攻击面」只写成「要检查什么」，不含可用于未授权目标的利用步骤。
// 命令以只读检查为主；少量变更类命令标注 kind='变更'，界面会额外提示执行前确认。

export interface Module {
  id: string;
  name: string;
  summary: string;
  scope: string[];
  risks: string[];
  checks: string[];
}

export const MODULES: Module[] = [
  {
    id: 'shared-responsibility',
    name: '责任共担与资产模型',
    summary: '先搞清楚哪些归云厂商、哪些归自己，以及账号/订阅/项目里到底有哪些资产。',
    scope: ['IaaS / PaaS / SaaS 的责任边界', '组织 → 账号 / 订阅 / 项目的层级', '资产清单、标签与归属人', '闲置与僵尸资源的清理'],
    risks: ['以为「上云了安全就由云厂商负责」', '资产散落在多个账号，没人说得清全貌', '资源没标签，出事无法归因', '测试资源长期不删，变成暴露面与成本黑洞'],
    checks: ['枚举全部账号 / 订阅 / 项目并确认归属', '核对所用服务的责任共担边界', '列出未打标签的资源', '清理长期无访问记录的资源'],
  },
  {
    id: 'iam',
    name: 'IAM 与身份权限',
    summary: '云上绝大多数事故都跟身份有关：权限给大了、密钥漏了、账号没人管了。',
    scope: ['用户 / 组 / 角色 / 服务账号', '访问密钥（AK/SK）与临时凭据', 'SSO、MFA 与登录策略', '策略、角色绑定与信任关系'],
    risks: ['长期 AK 硬编码在代码或实例里', '策略里出现 "*" 通配符权限', '角色信任关系允许任意账号扮演', '没开 MFA，离职账号未回收'],
    checks: ['列权限策略中的通配符与过宽 Action', '列长期密钥及最后使用时间', '检查 MFA 开启率与闲置账号', '审计跨账号角色的信任方'],
  },
  {
    id: 'network',
    name: '网络边界与暴露面',
    summary: '公网 IP、安全组、防火墙规则这三样，决定了别人能从哪条路摸到你的资源。',
    scope: ['VPC / VNet、子网与路由', '安全组 / NSG / 云防火墙', '公网 IP、负载均衡与私网连通', 'WAF 与 DDoS 防护'],
    risks: ['安全组对 0.0.0.0/0 开放 22 / 3389 / 数据库端口', '管理后台直接暴露公网', '负载均衡后面绕过 WAF 直连', '跨账号对等网络配置过宽'],
    checks: ['枚举公网 IP 与实际监听端口', '筛出全开放的安全组 / 防火墙规则', '核对远程管理端口的来源 IP', '检查 WAF 是否覆盖所有公网入口'],
  },
  {
    id: 'workload',
    name: '计算与工作负载',
    summary: '虚拟机、函数、容器跑起来的那一刻，镜像、元数据服务和函数角色就成了边界。',
    scope: ['虚拟机镜像与补丁基线', '实例元数据服务（IMDS）', 'Serverless 函数的执行角色', 'SSH / RDP 管理通道与堡垒机'],
    risks: ['镜像长期不更新，带着老漏洞上线', 'IMDSv1 可用，配合 SSRF 可读取实例角色凭据', '函数角色被给了远超业务需要的权限', '密钥直接写在实例配置里'],
    checks: ['核对镜像版本与补丁基线', '检查 IMDS 是否强制 v2', '列出函数角色及其权限', '检查远程管理是否经堡垒机 / VPN'],
  },
  {
    id: 'data',
    name: '数据与密钥',
    summary: '桶、快照、数据库、KMS：一个公开访问设置错了，数据就直接在公网上。',
    scope: ['对象存储桶与 ACL / 公共访问块', '磁盘快照与共享范围', '数据库的公网端点', 'KMS 密钥、加密与备份保护'],
    risks: ['存储桶被设为公开读 / 写', '快照被共享给外部账号', '数据库公网可达且口令简单', '密钥长期不轮换，备份可随意删除'],
    checks: ['枚举桶 ACL 与公共访问块状态', '检查快照共享范围', '核对数据库公网可达性', '检查密钥轮换周期与备份删除保护'],
  },
  {
    id: 'k8s',
    name: '容器与 Kubernetes',
    summary: '容器不是安全边界。特权、宿主机挂载和 cluster-admin 三样凑齐，等于把宿主机交出去。',
    scope: ['镜像来源、扫描与签名', 'Pod 安全上下文（privileged / hostPath）', 'RBAC 与 ClusterRoleBinding', 'NetworkPolicy、节点与 CI/CD 供应链'],
    risks: ['特权容器挂载宿主机根目录', 'cluster-admin 绑定给了普通服务账号', '没有 NetworkPolicy，Pod 之间随便通', '镜像来自不可信仓库且用 latest 标签'],
    checks: ['列高权限角色绑定与可 whoami 的身份', '筛 privileged / hostPath / hostNetwork', '检查默认 Namespace 的 NetworkPolicy', '对镜像跑漏洞扫描与基线检查'],
  },
  {
    id: 'logging',
    name: '日志、检测与响应',
    summary: '云上出事之后能不能复盘，全看事发前审计日志开没开、留了多久、写到了哪里。',
    scope: ['CloudTrail / Activity Log / Cloud Audit Logs', '阿里云 ActionTrail、腾讯云审计', '日志集中、保留期与防篡改', '检测规则与告警通道'],
    risks: ['审计只开了单区域，漏掉跨区操作', '日志保留 7 天，事发两周后已经没了', '日志存在被审计账号自己能删的地方', '有日志没人看，没有告警规则'],
    checks: ['确认多区域 trail 与管理事件已开启', '核对日志保留天数', '检查日志是否写入独立账号 / 项目', '列检测规则与告警通道'],
  },
  {
    id: 'governance',
    name: '合规与治理',
    summary: '一次扫描不等于持续合规；组织级策略、基线漂移和资源生命周期才是长期功课。',
    scope: ['CIS 基线与 CSPM 持续评估', '组织级策略（SCP / Azure Policy / 组织政策）', '配置漂移与变更审计', '成本、闲置资源与生命周期'],
    risks: ['多账号策略不统一，一处漏配全网生效', '基线只做了一次，之后一路漂移', 'IaC 模板里明文写密钥', '测试资源长期不回收，成本与风险一起涨'],
    checks: ['跑一次 CSPM / CIS 基线扫描', '核对组织级策略覆盖范围', '用 IaC 扫描拦住模板里的错误配置', '列长期未使用的资源与过期权限'],
  },
];

export interface ToolGroup {
  category: string;
  items: { name: string; platforms: string[]; purpose: string }[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    category: '云厂商 CLI 与原生能力',
    items: [
      { name: 'AWS CLI', platforms: ['AWS'], purpose: '查 IAM、EC2、S3、RDS 配置，导出 CloudTrail 事件' },
      { name: 'Azure CLI (az)', platforms: ['Azure'], purpose: '查角色分配、NSG、存储账户与活动日志' },
      { name: 'gcloud CLI', platforms: ['GCP'], purpose: '查项目、服务账号、防火墙规则与审计日志' },
      { name: 'aliyun-cli / ossutil', platforms: ['阿里云'], purpose: '查 ECS 安全组、RAM 用户、ActionTrail 与 OSS 桶' },
      { name: 'tccli', platforms: ['腾讯云'], purpose: '查 CAM 用户、VPC 安全组、CVM 与审计日志' },
      { name: 'CloudTrail / Azure Monitor / Cloud Audit Logs', platforms: ['AWS', 'Azure', 'GCP'], purpose: '各云的管理事件审计日志，是事后复盘的原始依据' },
      { name: 'ActionTrail / 云审计', platforms: ['阿里云', '腾讯云'], purpose: '国内云的操作审计入口' },
      { name: 'GuardDuty / Defender / SCC', platforms: ['AWS', 'Azure', 'GCP'], purpose: '云原生的威胁检测与配置风险提示' },
    ],
  },
  {
    category: '配置审计与 CSPM',
    items: [
      { name: 'Prowler', platforms: ['AWS', 'Azure', 'GCP'], purpose: '按 CIS 基线做多账号安全评估，输出可复核的检查项' },
      { name: 'ScoutSuite', platforms: ['AWS', 'Azure', 'GCP'], purpose: '多云配置审计，偏「把所有配置拉出来看」' },
      { name: 'Steampipe', platforms: ['AWS', 'Azure', 'GCP'], purpose: '用 SQL 查询云资源配置，适合批量筛出违规项' },
      { name: 'CloudSploit', platforms: ['AWS', 'Azure', 'GCP'], purpose: '云配置风险扫描，输出按严重度分组的结果' },
    ],
  },
  {
    category: '容器与 Kubernetes',
    items: [
      { name: 'kubectl', platforms: ['K8s'], purpose: '查 RBAC、Pod 安全上下文、NetworkPolicy 与事件' },
      { name: 'docker / crictl', platforms: ['容器'], purpose: '从宿主机视角看容器进程与资源占用' },
      { name: 'Trivy', platforms: ['容器', 'IaC'], purpose: '镜像漏洞扫描，也能扫 IaC 配置风险' },
      { name: 'kube-bench', platforms: ['K8s'], purpose: '按 CIS Kubernetes Benchmark 检查集群配置' },
      { name: 'OPA / Gatekeeper', platforms: ['K8s'], purpose: '用策略在准入阶段拒绝特权 Pod 等违规部署' },
      { name: 'Falco', platforms: ['容器', 'K8s'], purpose: '运行时检测异常行为，如容器内起 shell、挂敏感路径' },
    ],
  },
  {
    category: 'IaC 安全（部署前拦截）',
    items: [
      { name: 'Checkov', platforms: ['IaC'], purpose: '扫 Terraform / CloudFormation / K8s YAML 的错误配置' },
      { name: 'tfsec', platforms: ['IaC'], purpose: '专扫 Terraform 模板的安全风险' },
      { name: 'Terrascan', platforms: ['IaC'], purpose: '多格式 IaC 合规扫描' },
      { name: 'Semgrep（IaC 规则）', platforms: ['IaC'], purpose: '用自定义规则找模板里的明文密钥与过宽权限' },
    ],
  },
];

export type CmdKind = '只读' | '变更';

export interface CloudCommand {
  module: string;
  platform: string;
  kind: CmdKind;
  cmd: string;
  desc: string;
}

export const COMMANDS: CloudCommand[] = [
  // 责任共担与资产模型
  { module: '责任共担与资产模型', platform: 'AWS', kind: '只读', cmd: 'aws organizations list-accounts --query "Accounts[].{Id:Id,Name:Name,Status:Status}" --output table', desc: '列出组织下所有账号，先确认资产边界' },
  { module: '责任共担与资产模型', platform: 'Azure', kind: '只读', cmd: 'az account list --query "[].{Name:name,Id:id,State:state}" -o table', desc: '列出当前账号可访问的订阅' },
  { module: '责任共担与资产模型', platform: 'GCP', kind: '只读', cmd: 'gcloud projects list --format="table(projectId,name,lifecycleState)"', desc: '列出可见项目' },
  { module: '责任共担与资产模型', platform: '通用', kind: '只读', cmd: 'prowler aws', desc: '跑一次基线扫描（Azure / GCP 换对应子命令）' },

  // IAM 与身份权限
  { module: 'IAM 与身份权限', platform: 'AWS', kind: '只读', cmd: 'aws iam get-credential-report', desc: '生成凭据报告：口令、MFA、密钥年龄一目了然' },
  { module: 'IAM 与身份权限', platform: 'AWS', kind: '只读', cmd: 'aws iam list-access-keys --user-name <用户>', desc: '列出指定用户的 AK 及状态' },
  { module: 'IAM 与身份权限', platform: 'AWS', kind: '变更', cmd: 'aws iam update-access-key --access-key-id <AK> --status Inactive --user-name <用户>', desc: '确认泄露后先禁用密钥，再排查影响' },
  { module: 'IAM 与身份权限', platform: 'Azure', kind: '只读', cmd: 'az role assignment list --all --query "[].{Principal:principalName,Role:roleDefinitionName,Scope:scope}" -o table', desc: '列出所有角色分配，重点看 Owner / Contributor' },
  { module: 'IAM 与身份权限', platform: 'GCP', kind: '只读', cmd: 'gcloud iam service-accounts list --format="table(email,disabled)"', desc: '列出服务账号与启用状态' },
  { module: 'IAM 与身份权限', platform: '阿里云', kind: '只读', cmd: 'aliyun ram ListUsers', desc: '列出 RAM 用户' },
  { module: 'IAM 与身份权限', platform: '腾讯云', kind: '只读', cmd: 'tccli cam ListUsers', desc: '列出 CAM 用户' },
  { module: 'IAM 与身份权限', platform: 'K8s', kind: '只读', cmd: 'kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>', desc: '看某个服务账号实际能做什么' },
  { module: 'IAM 与身份权限', platform: 'K8s', kind: '变更', cmd: 'kubectl delete clusterrolebinding <绑定名>', desc: '删除确认过宽的高权限绑定' },

  // 网络边界与暴露面
  { module: '网络边界与暴露面', platform: 'AWS', kind: '只读', cmd: 'aws ec2 describe-security-groups --filters "Name=ip-permission.cidr,Values=0.0.0.0/0" --query "SecurityGroups[].{Name:GroupName,Id:GroupId}" --output table', desc: '筛出对全网开放的安全组' },
  { module: '网络边界与暴露面', platform: 'AWS', kind: '变更', cmd: 'aws ec2 revoke-security-group-ingress --group-id <sg-id> --protocol tcp --port 22 --cidr 0.0.0.0/0', desc: '收回一条确认多余的 SSH 全网规则' },
  { module: '网络边界与暴露面', platform: 'Azure', kind: '只读', cmd: 'az network nsg rule list --nsg-name <NSG> --resource-group <RG> --query "[?access==\'Allow\' && sourceAddressPrefix==\'*\']" -o table', desc: '筛出允许任意来源的 NSG 规则' },
  { module: '网络边界与暴露面', platform: 'GCP', kind: '只读', cmd: 'gcloud compute firewall-rules list --format="table(name,sourceRanges,allowed[].ports)"', desc: '列出防火墙规则与来源范围' },
  { module: '网络边界与暴露面', platform: '阿里云', kind: '只读', cmd: 'aliyun ecs DescribeSecurityGroups --RegionId cn-hangzhou', desc: '查看 ECS 安全组规则' },
  { module: '网络边界与暴露面', platform: '腾讯云', kind: '只读', cmd: 'tccli vpc DescribeSecurityGroups --region ap-guangzhou', desc: '查看 VPC 安全组规则' },

  // 计算与工作负载
  { module: '计算与工作负载', platform: 'AWS', kind: '只读', cmd: 'aws ec2 describe-instances --query "Reservations[].Instances[].{Id:InstanceId,PublicIp:PublicIpAddress,Image:ImageId,Imds:MetadataOptions.HttpTokens}" --output table', desc: '同时看公网暴露与 IMDS 版本' },
  { module: '计算与工作负载', platform: 'Azure', kind: '只读', cmd: 'az vm list -d --query "[].{Name:name,PowerState:powerState}" -o table', desc: '列出虚拟机与运行状态' },
  { module: '计算与工作负载', platform: 'GCP', kind: '只读', cmd: 'gcloud compute instances list --format="table(name,zone,status,networkInterfaces[0].accessConfigs[0].natIP)"', desc: '列出实例与外部 IP' },
  { module: '计算与工作负载', platform: 'AWS', kind: '只读', cmd: 'aws lambda list-functions --query "Functions[].{Name:FunctionName,Role:Role}" --output table', desc: '列出函数及其执行角色，核对权限是否过大' },
  { module: '计算与工作负载', platform: 'K8s', kind: '只读', cmd: 'kubectl get pods -A -o wide', desc: '看 Pod 分布、所在节点与 IP' },

  // 数据与密钥
  { module: '数据与密钥', platform: 'AWS', kind: '只读', cmd: 'aws s3api list-buckets --query "Buckets[].Name" --output table', desc: '列出全部存储桶' },
  { module: '数据与密钥', platform: 'AWS', kind: '只读', cmd: 'aws s3api get-public-access-block --bucket <桶名>', desc: '检查公共访问块是否全部开启' },
  { module: '数据与密钥', platform: 'Azure', kind: '只读', cmd: 'az storage account list --query "[].{Name:name,PublicBlob:allowBlobPublicAccess}" -o table', desc: '筛出允许公共 blob 访问的存储账户' },
  { module: '数据与密钥', platform: 'GCP', kind: '只读', cmd: 'gsutil ls -Lb gs://<桶名>', desc: '查看 GCS 桶的 ACL 与默认对象权限' },
  { module: '数据与密钥', platform: '阿里云', kind: '只读', cmd: 'ossutil stat oss://<桶名>', desc: '查看 OSS 桶的读写权限与区域' },
  { module: '数据与密钥', platform: 'AWS', kind: '只读', cmd: 'aws rds describe-db-instances --query "DBInstances[].{Id:DBInstanceIdentifier,Public:PubliclyAccessible}" --output table', desc: '筛出公网可达的数据库实例' },

  // 容器与 Kubernetes
  { module: '容器与 Kubernetes', platform: 'K8s', kind: '只读', cmd: 'kubectl get clusterrolebindings -o wide', desc: '列出集群级角色绑定，重点看 cluster-admin' },
  { module: '容器与 Kubernetes', platform: 'K8s', kind: '只读', cmd: `kubectl get pods -A -o json | jq -r '.items[] | select(.spec.containers[].securityContext.privileged==true) | .metadata.namespace + "/" + .metadata.name'`, desc: '筛出特权 Pod（需要 jq）' },
  { module: '容器与 Kubernetes', platform: 'K8s', kind: '只读', cmd: 'kubectl get networkpolicy -A', desc: '看哪些 Namespace 有网络策略，空结果本身就是风险' },
  { module: '容器与 Kubernetes', platform: '容器', kind: '只读', cmd: 'trivy image <镜像名>', desc: '扫描镜像中的已知漏洞' },
  { module: '容器与 Kubernetes', platform: 'K8s', kind: '只读', cmd: 'kube-bench', desc: '按 CIS Kubernetes Benchmark 检查集群配置' },
  { module: '容器与 Kubernetes', platform: 'K8s', kind: '变更', cmd: 'kubectl delete pod <Pod名> -n <命名空间>', desc: '确认违规后删除 Pod（先留存 yaml 与日志）' },

  // 日志、检测与响应
  { module: '日志、检测与响应', platform: 'AWS', kind: '只读', cmd: 'aws cloudtrail describe-trails --query "trailList[].{Name:Name,MultiRegion:IsMultiRegionTrail,Validation:LogFileValidationEnabled}" --output table', desc: '确认 trail 是否多区域、是否开启日志校验' },
  { module: '日志、检测与响应', platform: 'AWS', kind: '只读', cmd: 'aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=ConsoleLogin --max-results 20', desc: '查最近的控制台登录事件' },
  { module: '日志、检测与响应', platform: 'Azure', kind: '只读', cmd: 'az monitor activity-log list --max-events 50', desc: '查看订阅级活动日志' },
  { module: '日志、检测与响应', platform: 'GCP', kind: '只读', cmd: `gcloud logging read 'logName:"cloudaudit.googleapis.com"' --limit 50`, desc: '读取 Cloud Audit Logs' },
  { module: '日志、检测与响应', platform: '阿里云', kind: '只读', cmd: 'aliyun actiontrail LookupEvents', desc: '查询 ActionTrail 操作事件' },
  { module: '日志、检测与响应', platform: 'K8s', kind: '只读', cmd: 'kubectl get events -A --sort-by=.lastTimestamp | tail -30', desc: '看集群最近事件，排查异常调度与拉取失败' },

  // 合规与治理
  { module: '合规与治理', platform: 'AWS', kind: '只读', cmd: 'aws organizations list-policies --filter SERVICE_CONTROL_POLICY', desc: '列组织级 SCP，确认防护边界' },
  { module: '合规与治理', platform: 'Azure', kind: '只读', cmd: 'az policy assignment list -o table', desc: '列出已分配的 Azure Policy' },
  { module: '合规与治理', platform: 'GCP', kind: '只读', cmd: 'gcloud organizations list', desc: '列出组织资源，确认策略作用范围' },
  { module: '合规与治理', platform: 'IaC', kind: '只读', cmd: 'checkov -d .', desc: '扫当前目录的 IaC 模板，部署前拦住错误配置' },
  { module: '合规与治理', platform: 'IaC', kind: '只读', cmd: 'tfsec .', desc: '扫 Terraform 模板的安全风险' },
];

// 多平台命令：每条带平台标签，组件里单独渲染、单独复制
export interface PlatformCmd {
  platform: string;
  cmd: string;
}

export interface Control {
  category: string;
  check: string;
  verify: PlatformCmd[];
  harden: string;
}

export const CONTROLS: Control[] = [
  {
    category: '身份与密钥',
    check: '策略里有没有 "*"；长期 AK 最后使用时间；MFA 开通率；离职账号是否回收',
    verify: [
      { platform: 'AWS', cmd: 'aws iam get-credential-report' },
      { platform: 'Azure', cmd: 'az role assignment list --all -o table' },
      { platform: 'GCP', cmd: 'gcloud iam service-accounts list --format="table(email,disabled)"' },
      { platform: '阿里云', cmd: 'aliyun ram ListUsers' },
      { platform: '腾讯云', cmd: 'tccli cam ListUsers' },
      { platform: 'K8s', cmd: 'kubectl auth can-i --list' },
    ],
    harden: '最小权限 + 临时凭据替代长期 AK + 强制 MFA + 离职流程联动回收；密钥不进代码仓库',
  },
  {
    category: '网络暴露面',
    check: '0.0.0.0/0 入站规则；22 / 3389 / 3306 / 6379 的来源；管理后台是否直连公网',
    verify: [
      { platform: 'AWS', cmd: 'aws ec2 describe-security-groups --filters "Name=ip-permission.cidr,Values=0.0.0.0/0"' },
      { platform: 'Azure', cmd: `az network nsg rule list --nsg-name <NSG> --resource-group <RG> --query "[?access=='Allow' && sourceAddressPrefix=='*']" -o table` },
      { platform: 'GCP', cmd: 'gcloud compute firewall-rules list --format="table(name,sourceRanges)"' },
      { platform: '阿里云', cmd: 'aliyun ecs DescribeSecurityGroups --RegionId cn-hangzhou' },
      { platform: '腾讯云', cmd: 'tccli vpc DescribeSecurityGroups --region ap-guangzhou' },
    ],
    harden: '安全组按业务最小化；远程管理走堡垒机 / VPN；公网入口统一挂 WAF；定期跑暴露面巡检',
  },
  {
    category: '存储桶与快照',
    check: '桶 ACL 与公共访问块状态；快照是否共享给外部账号；是否开启了版本控制',
    verify: [
      { platform: 'AWS', cmd: 'aws s3api get-public-access-block --bucket <桶名>' },
      { platform: 'Azure', cmd: 'az storage account list --query "[].{Name:name,PublicBlob:allowBlobPublicAccess}" -o table' },
      { platform: 'GCP', cmd: 'gsutil ls -Lb gs://<桶名>' },
      { platform: '阿里云', cmd: 'ossutil stat oss://<桶名>' },
      { platform: '腾讯云', cmd: 'tccli cos GetBucketAcl --Bucket <桶名> --Region ap-guangzhou' },
    ],
    harden: '全账号开启 Block Public Access；桶策略拒绝明文传输；快照共享白名单；备份加删除保护',
  },
  {
    category: '实例元数据服务',
    check: 'IMDS 是否仍允许 v1；实例上有没有能发起 SSRF 的应用入口（Azure / GCP 没有 IMDSv2 概念，重点看实例元数据访问权限）',
    verify: [
      { platform: 'AWS', cmd: 'aws ec2 describe-instances --query "Reservations[].Instances[].{Id:InstanceId,Imds:MetadataOptions.HttpTokens}" --output table' },
      { platform: '实例内通用', cmd: 'curl -s -o /dev/null -w "%{http_code}\\n" http://169.254.169.254/latest/meta-data/   # 返回 401 表示已强制 IMDSv2' },
      { platform: '阿里云', cmd: 'aliyun ecs DescribeInstances --RegionId cn-hangzhou' },
      { platform: '腾讯云', cmd: 'tccli cvm DescribeInstances --region ap-guangzhou' },
    ],
    harden: '强制 IMDSv2（HttpTokens=required），hop limit 设为 1；Web 层加 SSRF 防护与出站白名单',
  },
  {
    category: '数据库与加密',
    check: '数据库公网可达性；口令与网络 ACL；KMS 密钥轮换；备份保留期',
    verify: [
      { platform: 'AWS', cmd: 'aws rds describe-db-instances --query "DBInstances[].{Id:DBInstanceIdentifier,Public:PubliclyAccessible}" --output table' },
      { platform: 'Azure', cmd: 'az postgres server list --query "[].{Name:name,Public:publicNetworkAccess}" -o table' },
      { platform: 'GCP', cmd: 'gcloud sql instances list --format="table(name,ipAddresses)"' },
      { platform: '阿里云', cmd: 'aliyun rds DescribeDBInstances --RegionId cn-hangzhou' },
      { platform: '腾讯云', cmd: 'tccli cdb DescribeDBInstances --region ap-guangzhou' },
    ],
    harden: '数据库移入私网；静态数据用 KMS 加密并定期轮换；备份异地、多版本、开启删除保护',
  },
  {
    category: 'K8s 权限与工作负载',
    check: 'cluster-admin 绑定给了谁；privileged / hostPath / hostNetwork；默认 NetworkPolicy（ACK / TKE 均可直接用 kubectl）',
    verify: [
      { platform: 'K8s', cmd: 'kubectl get clusterrolebindings -o wide' },
      { platform: 'K8s', cmd: 'kubectl get networkpolicy -A' },
      { platform: 'K8s', cmd: 'kube-bench' },
      { platform: 'IaC', cmd: 'checkov -d .' },
    ],
    harden: 'RBAC 收敛到最小权限；Gatekeeper 拒绝特权 Pod；默认 Namespace 设默认拒绝的 NetworkPolicy；镜像固定版本并扫描',
  },
  {
    category: '日志与检测',
    check: '审计是否覆盖所有区域；保留期多少天；日志是否写在被审计账号自己能删的地方',
    verify: [
      { platform: 'AWS', cmd: 'aws cloudtrail describe-trails' },
      { platform: 'Azure', cmd: 'az monitor activity-log list --max-events 50' },
      { platform: 'GCP', cmd: `gcloud logging read 'logName:"cloudaudit.googleapis.com"' --limit 50` },
      { platform: '阿里云', cmd: 'aliyun actiontrail LookupEvents' },
      { platform: '腾讯云', cmd: 'tccli cls DescribeTopics --region ap-guangzhou' },
    ],
    harden: '多区域 trail + 日志校验；日志集中到独立账号并设保留期；对根账号登录、权限变更、安全组改配置设告警',
  },
  {
    category: '供应链与 IaC',
    check: '镜像来源与 tag；CI 里有没有密钥明文；Terraform / YAML 模板里的过宽权限',
    verify: [
      { platform: 'IaC', cmd: 'checkov -d .' },
      { platform: 'IaC', cmd: 'tfsec .' },
      { platform: '容器', cmd: 'trivy image <镜像名>' },
      { platform: '通用', cmd: 'grep -rE "AKIA|ASIA|LTAI|AKID" . --include=*.tf --include=*.yaml' },
    ],
    harden: '只用可信镜像并固定版本；镜像签名与扫描入流水线；IaC 扫描作为合并前必过检查；CI 用 OIDC 换临时凭据',
  },
];

export interface CloudScenario {
  id: string;
  name: string;
  summary: string;
  signs: string[];
  steps: { title: string; goal: string; check: PlatformCmd[]; action: string }[];
}

export const SCENARIOS: CloudScenario[] = [
  {
    id: 'exposure',
    name: '公网暴露面收敛',
    summary: '把「互联网能访问到什么」列清楚，再一条条收回不必要的入口。',
    signs: ['收到云厂商的暴露风险提示', '资产表里公网 IP 越堆越多', '管理后台能从公网直接打开'],
    steps: [
      {
        title: '列资产与公网入口', goal: '先拿到一份完整清单，别凭印象动手。',
        check: [
          { platform: 'AWS', cmd: 'aws ec2 describe-instances --query "Reservations[].Instances[].{Id:InstanceId,PublicIp:PublicIpAddress}" --output table' },
          { platform: 'Azure', cmd: 'az vm list -d --query "[].{Name:name,PublicIp:publicIps}" -o table' },
          { platform: 'GCP', cmd: 'gcloud compute instances list --format="table(name,networkInterfaces[0].accessConfigs[0].natIP)"' },
          { platform: '阿里云', cmd: 'aliyun ecs DescribeInstances --RegionId cn-hangzhou' },
          { platform: '腾讯云', cmd: 'tccli cvm DescribeInstances --region ap-guangzhou' },
        ],
        action: '同步列出负载均衡、公网数据库、对象存储桶，以及各账号 / 订阅的入口',
      },
      {
        title: '筛出全开放规则', goal: '定位 0.0.0.0/0 的管理端口和数据库端口。',
        check: [
          { platform: 'AWS', cmd: 'aws ec2 describe-security-groups --filters "Name=ip-permission.cidr,Values=0.0.0.0/0"' },
          { platform: 'Azure', cmd: `az network nsg rule list --nsg-name <NSG> --resource-group <RG> --query "[?access=='Allow' && sourceAddressPrefix=='*']" -o table` },
          { platform: 'GCP', cmd: 'gcloud compute firewall-rules list --format="table(name,sourceRanges)"' },
          { platform: '阿里云', cmd: 'aliyun ecs DescribeSecurityGroups --RegionId cn-hangzhou' },
          { platform: '腾讯云', cmd: 'tccli vpc DescribeSecurityGroups --region ap-guangzhou' },
        ],
        action: '在结果里人工筛 0.0.0.0/0 或 * 来源的 22 / 3389 / 3306 / 6379 规则',
      },
      {
        title: '逐条判断是否必要', goal: '直接删规则可能断业务，先确认每条规则的用途与调用方。',
        check: [
          { platform: 'AWS', cmd: 'aws cloudtrail lookup-events --max-results 50' },
          { platform: 'Azure', cmd: 'az monitor activity-log list --max-events 50' },
          { platform: '阿里云', cmd: 'aliyun actiontrail LookupEvents' },
          { platform: '腾讯云', cmd: 'tccli cls DescribeTopics --region ap-guangzhou' },
        ],
        action: '和业务方确认后再决定：删除、缩小 CIDR、或改走堡垒机 / VPN',
      },
      {
        title: '加固并保留审计', goal: '把入口收窄，同时确保以后不再漂移。',
        check: [
          { platform: 'IaC', cmd: 'checkov -d .' },
          { platform: 'IaC', cmd: 'tfsec .' },
        ],
        action: '公网入口统一挂 WAF；把安全组纳入 IaC 管理，禁止手工开 0.0.0.0/0',
      },
      {
        title: '验证与常态化', goal: '确认收敛生效，并建立周期性巡检。',
        check: [
          { platform: 'AWS', cmd: 'aws ec2 describe-security-groups --filters "Name=ip-permission.cidr,Values=0.0.0.0/0"' },
          { platform: '阿里云', cmd: 'aliyun ecs DescribeSecurityGroups --RegionId cn-hangzhou' },
          { platform: '腾讯云', cmd: 'tccli vpc DescribeSecurityGroups --region ap-guangzhou' },
        ],
        action: '再跑一次全开放筛选，结果应为空或只剩已批准的例外；把巡检做成定时任务',
      },
    ],
  },
  {
    id: 'iam',
    name: 'IAM 权限过大收敛',
    summary: '从通配符权限和长期密钥入手，把「谁都能干一切」的状态收回到最小权限。',
    signs: ['审计发现策略里有 "*"', 'AK 出现在代码仓库或聊天记录', '某个服务账号能读全部资源'],
    steps: [
      {
        title: '拉出权限全景', goal: '先看清有哪些人、角色、密钥。',
        check: [
          { platform: 'AWS', cmd: 'aws iam get-credential-report' },
          { platform: 'Azure', cmd: 'az role assignment list --all -o table' },
          { platform: 'GCP', cmd: 'gcloud iam service-accounts list --format="table(email,disabled)"' },
          { platform: '阿里云', cmd: 'aliyun ram ListUsers' },
          { platform: '腾讯云', cmd: 'tccli cam ListUsers' },
          { platform: 'K8s', cmd: 'kubectl auth can-i --list' },
        ],
        action: '把账号、角色、密钥整理成一张表，逐行找业务负责人确认是否仍需要',
      },
      {
        title: '定位过宽与闲置', goal: '通配符权限、90 天未用的密钥、离职账号是三个重点。',
        check: [
          { platform: 'AWS', cmd: 'aws iam list-access-keys --user-name <用户>' },
          { platform: '阿里云', cmd: 'aliyun ram ListAccessKeys --UserName <用户>' },
          { platform: '腾讯云', cmd: 'tccli cam ListAccessKeys --TargetUin <Uin>' },
          { platform: 'K8s', cmd: 'kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>' },
        ],
        action: '对照最后使用时间，把闲置密钥与通配符权限标出来优先处理',
      },
      {
        title: '先禁用再收敛', goal: '确认泄露或闲置的凭据，先让它不可用。',
        check: [
          { platform: 'AWS', cmd: 'aws iam update-access-key --access-key-id <AK> --status Inactive --user-name <用户>' },
          { platform: '阿里云', cmd: 'aliyun ram UpdateAccessKey --UserAccessKeyId <AK> --Status Inactive --UserName <用户>' },
          { platform: '腾讯云', cmd: 'tccli cam UpdateAccessKey --AccessKeyId <AK> --Status Inactive' },
        ],
        action: '以上为「变更」命令，执行前确认业务依赖；先禁用不要直接删除，保留排查空间',
      },
      {
        title: '改最小权限', goal: '按实际调用收敛 Action 与资源范围。',
        check: [
          { platform: 'AWS', cmd: 'aws iam list-attached-user-policies --user-name <用户>' },
          { platform: '阿里云', cmd: 'aliyun ram ListAttachedUserPolicies --UserName <用户>' },
          { platform: '腾讯云', cmd: 'tccli cam ListPolicies' },
          { platform: '通用', cmd: 'grep -rE "AKIA|ASIA|LTAI|AKID" . --include=*.tf --include=*.yaml' },
        ],
        action: '只授予实际需要的 Action 与 Resource；能用角色临时凭据的就不要长期 AK',
      },
      {
        title: '验证与防复发', goal: '确认业务没断、权限也没回弹。',
        check: [
          { platform: 'AWS', cmd: 'aws iam get-credential-report' },
          { platform: '阿里云', cmd: 'aliyun ram ListUsers' },
          { platform: '腾讯云', cmd: 'tccli cam ListUsers' },
        ],
        action: 'CI 用 OIDC 换临时凭据；密钥扫描进代码提交检查；离职流程联动回收',
      },
    ],
  },
  {
    id: 'key-leak',
    name: 'AK / SK 疑似泄露响应',
    summary: '密钥一旦可能泄露，顺序是「确认 → 禁用 → 查使用 → 轮换 → 加固」，别先忙着删代码。',
    signs: ['AK 被提交到公开仓库', '出现陌生地域的 API 调用', '密钥使用量突然放大'],
    steps: [
      {
        title: '确认是哪把密钥', goal: '先把范围钉死，避免误伤正常业务。',
        check: [
          { platform: 'AWS', cmd: 'aws iam list-access-keys --user-name <用户>' },
          { platform: '阿里云', cmd: 'aliyun ram ListAccessKeys --UserName <用户>' },
          { platform: '腾讯云', cmd: 'tccli cam ListAccessKeys --TargetUin <Uin>' },
        ],
        action: '记录 AK 前缀、所属账号、创建时间，作为后续排查的标识；看最后使用时间与来源 IP',
      },
      {
        title: '立即禁用', goal: '止血优先，禁用比删除更稳妥。',
        check: [
          { platform: 'AWS', cmd: 'aws iam update-access-key --access-key-id <AK> --status Inactive --user-name <用户>' },
          { platform: '阿里云', cmd: 'aliyun ram UpdateAccessKey --UserAccessKeyId <AK> --Status Inactive --UserName <用户>' },
          { platform: '腾讯云', cmd: 'tccli cam UpdateAccessKey --AccessKeyId <AK> --Status Inactive' },
        ],
        action: '以上为「变更」命令；确认业务是否依赖这把密钥，必要时先准备替代凭据',
      },
      {
        title: '查使用记录', goal: '判断有没有已经被用起来。',
        check: [
          { platform: 'AWS', cmd: 'aws cloudtrail lookup-events --max-results 50' },
          { platform: '阿里云', cmd: 'aliyun actiontrail LookupEvents' },
          { platform: '腾讯云', cmd: 'tccli cls DescribeTopics --region ap-guangzhou' },
        ],
        action: '重点看是否创建了新用户、新密钥、安全组变更、资源导出等高风险动作',
      },
      {
        title: '轮换与清理', goal: '换掉凭据并清理攻击者可能留下的东西。',
        check: [
          { platform: 'AWS', cmd: 'aws iam list-access-keys --user-name <用户>' },
          { platform: '阿里云', cmd: 'aliyun ram ListAccessKeys --UserName <用户>' },
          { platform: '腾讯云', cmd: 'tccli cam ListAccessKeys --TargetUin <Uin>' },
        ],
        action: '签发新凭据并更新配置；删除确认异常新建的账号 / 密钥 / 资源',
      },
      {
        title: '加固', goal: '避免同一件事再来一次。',
        check: [
          { platform: '通用', cmd: 'grep -rE "AKIA|ASIA|LTAI|AKID" . --include=*.tf --include=*.yaml' },
          { platform: 'IaC', cmd: 'checkov -d .' },
        ],
        action: 'CI 改 OIDC 临时凭据；提交前密钥扫描；仓库历史泄露要清理并轮换所有曾暴露的凭据',
      },
    ],
  },
  {
    id: 'k8s-privileged',
    name: 'K8s 特权 Pod 治理',
    summary: '把 privileged、hostPath 和过宽 RBAC 一起收掉，别只删一个违规 Pod 就收工。',
    signs: ['基线扫描报 privileged / hostPath', '有人用 cluster-admin 跑日常任务', '容器里能看到宿主机文件'],
    steps: [
      {
        title: '列高权限绑定', goal: '先看谁有资格创建特权工作负载。',
        check: [
          { platform: 'K8s', cmd: 'kubectl get clusterrolebindings -o wide' },
          { platform: 'K8s', cmd: 'kubectl auth can-i --list --as=system:serviceaccount:<ns>:<sa>' },
          { platform: '腾讯云 TKE', cmd: 'tccli tke DescribeClusters --region ap-guangzhou' },
        ],
        action: 'ACK / TKE 的集群都可直接用 kubectl 查；把绑定主体整理出来找业务确认是否仍需要',
      },
      {
        title: '定位违规 Pod', goal: '把所有特权 / 宿主机挂载的 Pod 找全。',
        check: [
          { platform: 'K8s', cmd: `kubectl get pods -A -o json | jq -r '.items[] | select(.spec.containers[].securityContext.privileged==true) | .metadata.namespace + "/" + .metadata.name'` },
          { platform: 'K8s', cmd: 'kubectl get networkpolicy -A' },
        ],
        action: '同时检查 hostPath、hostNetwork、hostPID，以及默认 Namespace 有没有 NetworkPolicy',
      },
      {
        title: '评估与整改', goal: '删之前先留证，并确认业务是否能去掉特权。',
        check: [
          { platform: 'K8s', cmd: 'kubectl get pod <Pod名> -n <ns> -o yaml > /evidence/<Pod名>.yaml' },
          { platform: 'K8s', cmd: 'kubectl describe pod <Pod名> -n <ns>' },
        ],
        action: '大多数业务并不需要特权；确需访问宿主机资源的，改用明确的局部挂载而非根目录',
      },
      {
        title: '准入拦截', goal: '靠人自觉不够，要在部署阶段就拦住。',
        check: [
          { platform: 'K8s', cmd: 'kube-bench' },
          { platform: 'IaC', cmd: 'checkov -d .' },
        ],
        action: '用 Gatekeeper / Pod Security 拒绝 privileged 与宿主根目录挂载；NetworkPolicy 默认拒绝东西向流量',
      },
      {
        title: '验证', goal: '确认存量清零、新增被拦。',
        check: [
          { platform: 'K8s', cmd: `kubectl get pods -A -o json | jq -r '.items[] | select(.spec.containers[].securityContext.privileged==true) | .metadata.namespace + "/" + .metadata.name'` },
          { platform: 'K8s', cmd: 'kubectl get pods -A' },
        ],
        action: '再跑一次筛选结果应为空；用一个测试 YAML 验证准入策略生效；基线检查放进 CI / CD',
      },
    ],
  },
];
