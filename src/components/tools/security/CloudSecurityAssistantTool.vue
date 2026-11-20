<template>
  <div class="space-y-4">
    <TabView :tabs="['模块地图', '工具与命令速查', '检查点与加固', '场景化流程']">
      <!-- ① 模块地图 -->
      <template #tab-0>
        <div class="space-y-4">
          <p class="text-xs leading-relaxed" style="color: var(--color-text-muted);">
            云安全先按这 8 个模块拆，每个模块点开看「管什么 / 常见风险 / 该查什么」。命令和工具都在后两个标签里按模块对应。
          </p>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <button
              v-for="(m, i) in MODULES"
              :key="m.id"
              @click="selectedModule = m.id"
              class="text-left rounded-md border p-3 transition-all"
              :style="selectedModule === m.id
                ? 'border-color: var(--color-primary); background: var(--color-bg-secondary);'
                : 'border-color: var(--color-border); background: var(--color-bg-secondary);'"
            >
              <span class="module-num">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="block text-xs font-semibold mt-1" style="color: var(--color-text);">{{ m.name }}</span>
              <span class="block text-[11px] mt-1 leading-snug" style="color: var(--color-text-muted);">{{ m.summary }}</span>
            </button>
          </div>

          <div v-if="currentModule" class="rounded-md border p-4" style="border-color: var(--color-border);">
            <h3 class="text-sm font-semibold" style="color: var(--color-text);">{{ currentModule.name }}</h3>
            <p class="text-xs mt-1 leading-relaxed" style="color: var(--color-text-secondary);">{{ currentModule.summary }}</p>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
              <div>
                <p class="col-lbl">管什么</p>
                <ul class="col-list"><li v-for="(x, i) in currentModule.scope" :key="i">· {{ x }}</li></ul>
              </div>
              <div>
                <p class="col-lbl warn">常见风险</p>
                <ul class="col-list"><li v-for="(x, i) in currentModule.risks" :key="i">· {{ x }}</li></ul>
              </div>
              <div>
                <p class="col-lbl ok">该查什么</p>
                <ul class="col-list"><li v-for="(x, i) in currentModule.checks" :key="i">· {{ x }}</li></ul>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- ② 工具与命令速查 -->
      <template #tab-1>
        <div class="space-y-5">
          <div>
            <h4 class="section-h !mt-0">涉及哪些工具</h4>
            <div class="space-y-3">
              <div v-for="(g, i) in TOOL_GROUPS" :key="i" class="rounded-md border p-3" style="border-color: var(--color-border);">
                <p class="text-xs font-semibold mb-2" style="color: var(--color-text);">{{ g.category }}</p>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-1.5">
                  <div v-for="(t, j) in g.items" :key="j" class="text-[11px] leading-snug">
                    <span class="font-medium" style="color: var(--color-text);">{{ t.name }}</span>
                    <span class="ml-1" style="color: var(--color-text-muted);">[{{ t.platforms.join(' / ') }}]</span>
                    <span style="color: var(--color-text-secondary);"> — {{ t.purpose }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div>
            <h4 class="section-h">涉及哪些命令</h4>
            <div class="flex flex-wrap gap-2 mb-3">
              <select v-model="cmdModule" class="filter-select">
                <option value="全部模块">全部模块</option>
                <option v-for="m in MODULES" :key="m.id" :value="m.name">{{ m.name }}</option>
              </select>
              <select v-model="cmdPlatform" class="filter-select">
                <option v-for="p in platformOptions" :key="p" :value="p">{{ p }}</option>
              </select>
              <select v-model="cmdKind" class="filter-select">
                <option value="全部">全部类型</option>
                <option value="只读">只读</option>
                <option value="变更">变更</option>
              </select>
              <span class="self-center text-xs" style="color: var(--color-text-muted);">{{ filteredCommands.length }} 条</span>
            </div>

            <div class="rounded-md border overflow-x-auto" style="border-color: var(--color-border);">
              <table class="w-full text-xs">
                <thead>
                  <tr style="background-color: var(--color-bg-tertiary);">
                    <th class="px-3 py-2 text-left font-medium whitespace-nowrap" style="color: var(--color-text-secondary);">模块</th>
                    <th class="px-3 py-2 text-left font-medium whitespace-nowrap" style="color: var(--color-text-secondary);">平台</th>
                    <th class="px-3 py-2 text-left font-medium whitespace-nowrap" style="color: var(--color-text-secondary);">类型</th>
                    <th class="px-3 py-2 text-left font-medium" style="color: var(--color-text-secondary);">命令</th>
                    <th class="px-3 py-2 text-left font-medium" style="color: var(--color-text-secondary);">用途</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(c, i) in filteredCommands" :key="i" class="border-t align-top" :style="{ borderColor: 'var(--color-border)' }">
                    <td class="px-3 py-2 whitespace-nowrap" style="color: var(--color-text-muted);">{{ c.module }}</td>
                    <td class="px-3 py-2 whitespace-nowrap" style="color: var(--color-text);">{{ c.platform }}</td>
                    <td class="px-3 py-2"><span class="kind-pill" :class="c.kind === '变更' ? 'kind-change' : 'kind-read'">{{ c.kind }}</span></td>
                    <td class="px-3 py-2" style="min-width: 20rem;">
                      <code class="cmd-text">{{ c.cmd }}</code>
                      <div class="mt-1.5"><CopyButton :text="c.cmd" /></div>
                    </td>
                    <td class="px-3 py-2" style="color: var(--color-text-secondary);">{{ c.desc }}</td>
                  </tr>
                  <tr v-if="filteredCommands.length === 0">
                    <td colspan="5" class="px-3 py-8 text-center" style="color: var(--color-text-muted);">这个组合下没有命令</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="text-xs mt-2 leading-relaxed" style="color: var(--color-text-muted);">
              标「变更」的命令会真正修改云上配置（禁用密钥、删规则、删 Pod），执行前请确认影响范围；各云 CLI 版本参数有差异，必要时用 <code style="color: var(--color-primary);">--help</code> 核对。
            </p>
          </div>
        </div>
      </template>

      <!-- ③ 检查点与加固 -->
      <template #tab-2>
        <div class="space-y-3">
          <p class="text-xs leading-relaxed" style="color: var(--color-text-muted);">
            以防御为主：每类风险只写「要检查什么」和「怎么加固」，给的都是只读验证命令。按这张表过一遍，基本能覆盖云上最常见的失守点。
          </p>
          <div v-for="(c, i) in CONTROLS" :key="i" class="rounded-md border p-4" style="border-color: var(--color-border); background-color: var(--color-bg-secondary);">
            <p class="text-sm font-semibold mb-3" style="color: var(--color-text);">{{ c.category }}</p>
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div>
                <p class="col-lbl warn">要检查什么</p>
                <p class="text-xs leading-relaxed" style="color: var(--color-text-secondary);">{{ c.check }}</p>
              </div>
              <div>
                <p class="col-lbl">只读验证（按云选，逐条复制）</p>
                <div class="space-y-2">
                  <div v-for="(v, k) in c.verify" :key="k">
                    <div class="flex items-center gap-1.5 mb-1">
                      <span class="plat-pill">{{ v.platform }}</span>
                      <CopyButton :text="v.cmd" />
                    </div>
                    <code class="cmd-text">{{ v.cmd }}</code>
                  </div>
                </div>
              </div>
              <div>
                <p class="col-lbl ok">加固动作</p>
                <p class="text-xs leading-relaxed" style="color: var(--color-text-secondary);">{{ c.harden }}</p>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- ④ 场景化流程 -->
      <template #tab-3>
        <div class="space-y-4">
          <div class="flex flex-wrap gap-2">
            <button
              v-for="s in SCENARIOS"
              :key="s.id"
              @click="selectedScenario = s.id"
              class="px-3 py-1.5 rounded-full text-xs font-medium transition-all"
              :style="selectedScenario === s.id
                ? 'background: var(--color-primary); color: #fff;'
                : 'background: var(--color-bg-secondary); color: var(--color-text-muted); border: 1px solid var(--color-border);'"
            >{{ s.name }}</button>
          </div>

          <div v-if="currentScenario" class="space-y-4">
            <div class="rounded-md border p-4" style="border-color: var(--color-border); background-color: var(--color-bg-secondary);">
              <div class="flex items-start justify-between gap-3 flex-wrap">
                <div class="min-w-0">
                  <h3 class="text-sm font-semibold" style="color: var(--color-text);">{{ currentScenario.name }}</h3>
                  <p class="text-xs mt-1 leading-relaxed" style="color: var(--color-text-secondary);">{{ currentScenario.summary }}</p>
                </div>
                <CopyButton :text="allScenarioCmds(currentScenario)" />
              </div>
              <div class="flex flex-wrap gap-1.5 mt-3">
                <span class="text-xs" style="color: var(--color-text-muted);">适用迹象：</span>
                <span v-for="(g, i) in currentScenario.signs" :key="i" class="sign-chip">{{ g }}</span>
              </div>
            </div>

            <div class="space-y-3">
              <div v-for="(st, i) in currentScenario.steps" :key="i" class="step-card">
                <div class="flex items-start gap-3">
                  <span class="step-num">{{ i + 1 }}</span>
                  <div class="min-w-0">
                    <p class="text-sm font-semibold" style="color: var(--color-text);">{{ st.title }}</p>
                    <p class="text-xs mt-0.5 leading-relaxed" style="color: var(--color-text-muted);">{{ st.goal }}</p>
                  </div>
                </div>
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3">
                  <div class="side-card">
                    <p class="col-lbl !mb-1.5">检查命令（按云选，逐条复制）</p>
                    <div class="space-y-2">
                      <div v-for="(v, k) in st.check" :key="k">
                        <div class="flex items-center gap-1.5 mb-1">
                          <span class="plat-pill">{{ v.platform }}</span>
                          <CopyButton :text="v.cmd" />
                        </div>
                        <code class="cmd-text">{{ v.cmd }}</code>
                      </div>
                    </div>
                  </div>
                  <div class="side-card">
                    <p class="col-lbl ok !mb-1.5">加固动作</p>
                    <p class="text-xs leading-relaxed" style="color: var(--color-text-secondary);">{{ st.action }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </TabView>

    <p class="text-xs" style="color: var(--color-text-muted);">
      本工具只做只读检查与防御加固参考，不含可用于未授权目标的攻击步骤；所有操作请在你拥有合法授权的账号与资源上执行。
    </p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import TabView from '../../common/TabView.vue';
import CopyButton from '../../common/CopyButton.vue';
import {
  MODULES,
  TOOL_GROUPS,
  COMMANDS,
  CONTROLS,
  SCENARIOS,
  type CloudScenario,
} from './cloudSecurityData';

const selectedModule = ref(MODULES[0].id);
const currentModule = computed(() => MODULES.find((m) => m.id === selectedModule.value) || MODULES[0]);

const platformOptions = computed(() => ['全部', ...Array.from(new Set(COMMANDS.map((c) => c.platform)))]);
const cmdModule = ref('全部模块');
const cmdPlatform = ref('全部');
const cmdKind = ref('全部');

const filteredCommands = computed(() => COMMANDS.filter((c) => {
  if (cmdModule.value !== '全部模块' && c.module !== cmdModule.value) return false;
  if (cmdPlatform.value !== '全部' && c.platform !== cmdPlatform.value) return false;
  if (cmdKind.value !== '全部' && c.kind !== cmdKind.value) return false;
  return true;
}));

const selectedScenario = ref(SCENARIOS[0].id);
const currentScenario = computed(() => SCENARIOS.find((s) => s.id === selectedScenario.value) || SCENARIOS[0]);

function allScenarioCmds(s: CloudScenario): string {
  return s.steps
    .map((st, i) => {
      const checks = st.check.map((v) => `# ${v.platform}\n${v.cmd}`).join('\n');
      return `# ${i + 1}. ${st.title}\n# 检查（只读）\n${checks}\n# 加固\n${st.action}`;
    })
    .join('\n\n');
}
</script>

<style scoped>
.module-num { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.68rem; font-weight: 700; color: var(--color-primary); }
.section-h { font-size: 0.8rem; font-weight: 700; color: var(--color-text); margin: 0 0 0.6rem; }
.col-lbl { font-size: 0.68rem; font-weight: 700; color: var(--color-text-muted); margin-bottom: 0.35rem; }
.col-lbl.warn { color: #dc2626; }
.col-lbl.ok { color: var(--color-primary); }
.col-list { font-size: 0.72rem; line-height: 1.7; color: var(--color-text-secondary); }
.filter-select { border-radius: 0.4rem; border: 1px solid var(--color-border); padding: 0.35rem 0.6rem; font-size: 0.72rem; background: var(--color-bg-secondary); color: var(--color-text); }
.kind-pill { font-size: 0.62rem; font-weight: 700; padding: 0.1rem 0.4rem; border-radius: 0.3rem; white-space: nowrap; }
.plat-pill { font-size: 0.62rem; font-weight: 700; padding: 0.1rem 0.45rem; border-radius: 0.3rem; background: var(--color-bg-tertiary); color: var(--color-primary); white-space: nowrap; }
.kind-read { background: var(--color-primary-light); color: var(--color-primary); }
.kind-change { background: rgba(239, 68, 68, 0.12); color: #dc2626; }
.cmd-text { display: block; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.68rem; line-height: 1.5; white-space: pre-wrap; word-break: break-all; padding: 0.45rem 0.6rem; border-radius: 0.35rem; background: var(--color-bg-tertiary); color: var(--color-text-secondary); }
.sign-chip { font-size: 0.68rem; padding: 0.1rem 0.45rem; border-radius: 0.35rem; background: var(--color-bg-tertiary); color: var(--color-text-secondary); }
.step-card { border-radius: 0.55rem; border: 1px solid var(--color-border); padding: 0.85rem; background: var(--color-bg-secondary); }
.step-num { flex-shrink: 0; width: 1.5rem; height: 1.5rem; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; background: var(--color-primary); color: #fff; }
.side-card { border-radius: 0.45rem; border: 1px solid var(--color-border); padding: 0.65rem; background: var(--color-bg); min-width: 0; }
.cmd-row { display: flex; align-items: flex-start; gap: 0.45rem; flex-wrap: wrap; }
.cmd-row > :first-child { flex: 1 1 13rem; min-width: 0; }
</style>
