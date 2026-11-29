/**
 * 教程原理图播放器（渐进增强，参照示例的交互方式）
 *
 * 核心行为：
 *   - 完整流程始终画在图上，所有节点常驻；未到的步骤只是低亮，不是隐藏。
 *   - 滚动到图里自动播放一次；到哪一步，哪一步高亮，连线流动 + 粒子沿路径运动。
 *   - 控制面板左右分栏：左「步骤列表」，右「当前步骤详情」。
 *
 * 两种模式：
 *   1. data-steps='[{"t":"标题","d":"说明"}, ...]'
 *      元素用 data-step="N"（N 从 0 开始）分组；连线组再加 data-flow="1"。
 *   2. data-routes='["路线 A","路线 B"]'
 *      左右两栏分别用 data-route="a"/"b"，连线用 data-route-flow="a"/"b"。
 *
 * 无 JS / 未播放时整图完整可见，爬虫与静态阅读不受影响。
 */

interface DiagramStep {
  t: string;
  d: string;
  k?: string[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  replay:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3.2-6.9"/><path d="M21 3v5h-5"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
};

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = ''
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function reduced(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function iconButton(cls: string, icon: string, label: string): HTMLButtonElement {
  const btn = h('button', cls);
  btn.type = 'button';
  const ico = h('span', 'dg-ico');
  ico.innerHTML = icon;
  btn.append(ico, h('span', 'dg-label', label));
  btn.setAttribute('aria-label', label);
  return btn;
}

function spawnParticle(svg: SVGSVGElement, layer: SVGGElement, path: SVGPathElement): void {
  if (!path.id) path.id = `dg-path-${Math.random().toString(36).slice(2, 9)}`;
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('class', 'dg-particle-dot');
  dot.setAttribute('r', '3.4');
  const motion = document.createElementNS(SVG_NS, 'animateMotion');
  motion.setAttribute('dur', '1.5s');
  motion.setAttribute('repeatCount', 'indefinite');
  const mpath = document.createElementNS(SVG_NS, 'mpath');
  mpath.setAttribute('href', `#${path.id}`);
  motion.append(mpath);
  dot.append(motion);
  layer.append(dot);
}

function particleLayer(svg: SVGSVGElement): SVGGElement {
  const existing = svg.querySelector<SVGGElement>('g.dg-particles');
  if (existing) return existing;
  const layer = document.createElementNS(SVG_NS, 'g');
  layer.setAttribute('class', 'dg-particles');
  svg.append(layer);
  return layer;
}

function clearParticles(fig: HTMLElement): void {
  fig.querySelectorAll('g.dg-particles').forEach((n) => n.remove());
}

export function initDiagramPlayers(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('figure.dg-figure[data-steps]').forEach(setupFigure);
  root.querySelectorAll<HTMLElement>('figure.dg-figure[data-routes]').forEach(setupCompare);
}

// ───────────────────────── 分步流程 ─────────────────────────

function setupFigure(fig: HTMLElement): void {
  if (fig.dataset.playerReady === '1') return;

  let steps: DiagramStep[] = [];
  try {
    const parsed: unknown = JSON.parse(fig.dataset.steps || '[]');
    if (Array.isArray(parsed)) steps = parsed as DiagramStep[];
  } catch {
    return;
  }
  if (!steps.length) return;
  fig.dataset.playerReady = '1';

  const total = steps.length;
  const targets = Array.from(fig.querySelectorAll<SVGElement>('[data-step]'));
  const baseInterval = Number(fig.dataset.interval) || 1800;
  const svg = fig.querySelector('svg');
  const compact = fig.hasAttribute('data-compact');

  let step = 0;
  let playing = false;
  let autoStarted = false;
  let speed = 0.5;
  let timer: number | undefined;

  // ---------- 播放条 ----------
  const player = h('div', 'dg-player');
  const prevBtn = iconButton('dg-btn dg-btn-icon', ICON.prev, '上一步');
  const playBtn = iconButton('dg-btn dg-btn-primary', ICON.play, '播放流程');
  const nextBtn = iconButton('dg-btn dg-btn-icon', ICON.next, '下一步');
  const replayBtn = iconButton('dg-btn dg-btn-icon', ICON.replay, '重播');
  const playLabel = playBtn.querySelector<HTMLElement>('.dg-label')!;
  const playIco = playBtn.querySelector<HTMLElement>('.dg-ico')!;

  const speedSel = h('select', 'dg-speed');
  speedSel.setAttribute('aria-label', '播放速度');
  [
    ['0.5', '0.5×'],
    ['1', '1×'],
    ['1.5', '1.5×'],
    ['2', '2×'],
  ].forEach(([value, label]) => {
    const opt = h('option', '', label);
    opt.value = value;
    speedSel.append(opt);
  });
  speedSel.value = '0.5';

  const progress = h('div', 'dg-progress');
  const fill = h('span', 'dg-progress-fill');
  progress.append(fill);

  // 紧凑模式只保留 播放/暂停 + 速度，供 Hero 内联
  if (compact) {
    player.append(playBtn, speedSel);
  } else {
    player.append(prevBtn, playBtn, nextBtn, replayBtn, speedSel);
  }

  // ---------- 左右分栏：步骤列表 | 步骤详情（紧凑模式省略） ----------
  let panel: HTMLElement | null = null;
  let stepEls: HTMLButtonElement[] = [];
  let detailTag: HTMLElement | null = null;
  let detailTitle: HTMLElement | null = null;
  let detailDesc: HTMLElement | null = null;
  let detailPointsHead: HTMLElement | null = null;
  let detailPoints: HTMLElement | null = null;

  if (!compact) {
    panel = h('div', 'dg-chain-panel');
    const listCol = h('div', 'dg-step-list');
    const detailCol = h('div', 'dg-detail');

    stepEls = steps.map((s, i) => {
      const chip = h('button', 'dg-step-item');
      chip.type = 'button';
      chip.append(h('span', 'dg-step-num', String(i + 1)), h('span', 'dg-step-name', s.t));
      listCol.append(chip);
      return chip;
    });

    detailTag = h('span', 'dg-detail-tag');
    detailTitle = h('span', 'dg-detail-title');
    const detailHead = h('div', 'dg-detail-head');
    detailHead.append(detailTag, detailTitle);
    detailDesc = h('p', 'dg-detail-desc');
    detailPointsHead = h('div', 'dg-points-head', '关键动作');
    detailPoints = h('ol', 'dg-points');
    detailCol.append(detailHead, detailDesc, detailPointsHead, detailPoints);

    panel.append(listCol, detailCol);
  }

  const anchor = svg ? svg.nextSibling : fig.firstChild;
  if (compact && svg) {
    fig.insertBefore(player, svg);
    fig.insertBefore(progress, svg);
  } else {
    if (panel) fig.insertBefore(panel, anchor);
    fig.insertBefore(progress, anchor);
    fig.insertBefore(player, anchor);
  }

  function clearTimer(): void {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
  }

  function updateProgress(): void {
    fill.style.transition = 'none';
    fill.style.width = '0%';
    if (playing && !reduced()) {
      void fill.offsetWidth;
      fill.style.transition = `width ${Math.max(500, baseInterval / speed)}ms linear`;
      fill.style.width = '100%';
    }
  }

  function updateParticles(): void {
    if (!svg) return;
    clearParticles(fig);
    if (reduced()) return;
    const layer = particleLayer(svg);
    targets
      .filter(
        (el) => el.getAttribute('data-step') === String(step) && el.hasAttribute('data-flow')
      )
      .forEach((el) => {
        el.querySelectorAll('path').forEach((p) => spawnParticle(svg, layer, p as SVGPathElement));
      });
  }

  function apply(): void {
    // 关键：所有节点常驻，只切换「当前步」高亮，不再隐藏未到的步骤
    for (const el of targets) {
      const s = Number(el.getAttribute('data-step') || '0');
      const isCurrent = s === step;
      el.classList.toggle('is-active', isCurrent);
      el.classList.toggle('is-idle', !isCurrent);
      el.classList.toggle('dg-pulse', isCurrent && el.classList.contains('dg-pop'));
    }

    stepEls.forEach((el, i) => {
      el.classList.toggle('is-current', i === step);
      el.classList.toggle('is-passed', i < step);
      if (i === step) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    });

    const s = steps[step];
    if (detailTag && detailTitle && detailDesc && detailPoints && detailPointsHead) {
      detailTag.textContent = `步骤 ${step + 1} / ${total}`;
      detailTitle.textContent = s.t;
      detailDesc.textContent = s.d;
      detailPoints.replaceChildren();
      detailPointsHead.hidden = !s.k?.length;
      (s.k || []).forEach((point) => {
        detailPoints!.append(h('li', 'dg-point', point));
      });
    }

    playLabel.textContent = playing ? '暂停' : '播放';
    playIco.innerHTML = playing ? ICON.pause : ICON.play;
    playBtn.setAttribute('aria-label', playing ? '暂停播放' : '播放流程动画');
    updateProgress();
    updateParticles();
  }

  function goTo(index: number): void {
    step = Math.min(total - 1, Math.max(0, index));
    apply();
  }

  function schedule(): void {
    clearTimer();
    if (!playing) return;
    timer = window.setTimeout(() => {
      // 到末尾自动回到第一步继续循环，除非用户主动点暂停
      goTo(step >= total - 1 ? 0 : step + 1);
      schedule();
    }, Math.max(500, baseInterval / speed));
  }

  function pause(): void {
    playing = false;
    clearTimer();
    apply();
  }

  function play(): void {
    if (step >= total - 1) goTo(0);
    playing = true;
    apply();
    schedule();
  }

  playBtn.addEventListener('click', () => (playing ? pause() : play()));
  prevBtn.addEventListener('click', () => {
    pause();
    goTo(step - 1);
  });
  nextBtn.addEventListener('click', () => {
    pause();
    goTo(step + 1);
  });
  replayBtn.addEventListener('click', () => {
    goTo(0);
    playing = true;
    apply();
    schedule();
  });
  speedSel.addEventListener('change', () => {
    speed = Number(speedSel.value) || 1;
    if (playing) schedule();
  });
  stepEls.forEach((el, i) => {
    el.addEventListener('click', () => {
      pause();
      goTo(i);
    });
  });
  if (!compact) {
    document.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        pause();
        goTo(step + 1);
      }
      if (e.key === 'ArrowLeft') {
        pause();
        goTo(step - 1);
      }
    });
  }

  apply();

  // 滚动进视野自动开始循环播放，直到用户点暂停
  if (!reduced() && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !autoStarted) {
            autoStarted = true;
            goTo(0);
            play();
            io.disconnect();
          }
        }
      },
      { threshold: 0.35 }
    );
    io.observe(fig);
  }
}

// ───────────────────────── 双路线对照 ─────────────────────────

function setupCompare(fig: HTMLElement): void {
  if (fig.dataset.routeReady === '1') return;

  let routes: string[] = [];
  try {
    const parsed: unknown = JSON.parse(fig.dataset.routes || '[]');
    if (Array.isArray(parsed)) routes = parsed as string[];
  } catch {
    return;
  }
  if (routes.length < 2) return;

  const sideA = Array.from(fig.querySelectorAll<SVGElement>('[data-route="a"]'));
  const sideB = Array.from(fig.querySelectorAll<SVGElement>('[data-route="b"]'));
  if (!sideA.length || !sideB.length) return;

  fig.dataset.routeReady = '1';
  const svg = fig.querySelector('svg');
  let active: 'a' | 'b' | null = null;

  const bar = h('div', 'dg-routebar');
  const label = h('span', 'dg-route-label', '对照路线');
  const btnA = h('button', 'dg-route-btn', routes[0] || '路线 A');
  const btnB = h('button', 'dg-route-btn', routes[1] || '路线 B');
  btnA.type = 'button';
  btnB.type = 'button';
  bar.append(label, btnA, btnB);

  const anchor = svg ? svg.nextSibling : fig.firstChild;
  fig.insertBefore(bar, anchor);

  function applyRoute(): void {
    sideA.forEach((n) => {
      n.classList.toggle('is-dim', active === 'b');
      n.classList.toggle('is-lit', active === 'a');
    });
    sideB.forEach((n) => {
      n.classList.toggle('is-dim', active === 'a');
      n.classList.toggle('is-lit', active === 'b');
    });
    btnA.classList.toggle('is-on', active === 'a');
    btnB.classList.toggle('is-on', active === 'b');

    if (svg) {
      clearParticles(fig);
      const layer = active && !reduced() ? particleLayer(svg) : null;
      fig.querySelectorAll<SVGElement>('[data-route-flow]').forEach((g) => {
        const on = active !== null && g.getAttribute('data-route-flow') === active;
        g.classList.toggle('is-lit', on);
        if (on && layer) {
          g.querySelectorAll('path').forEach((p) => spawnParticle(svg!, layer, p as SVGPathElement));
        }
      });
    }
  }

  function toggle(r: 'a' | 'b'): void {
    active = active === r ? null : r;
    applyRoute();
  }

  btnA.addEventListener('click', () => toggle('a'));
  btnB.addEventListener('click', () => toggle('b'));
  applyRoute();
}
