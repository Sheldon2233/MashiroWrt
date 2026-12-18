'use strict';
'require baseclass';

/* MashiroWrt · Cards & Buttons v2.1
   与 v1 API 完全兼容：createCard / createButton / createPortButton / refreshIcon 参数不变，新增可选项。
   新增：createBadge、createMeter、createSegmented、createPortGrid、createSubcard、withLoading、icon(name)。
   文字一律以文本节点插入，图标可传 SVG 节点或内置图标名。 */
const components = (() => {
    'use strict';
    const NS = 'http://www.w3.org/2000/svg';

    function el(tag, cls, content) {
        const d = document.createElement(tag);
        if (cls) d.className = cls;
        if (content != null) {
            const items = Array.isArray(content) ? content : [content];
            for (const v of items) if (v != null) d.append(v.nodeType ? v : document.createTextNode(String(v)));
        }
        return d;
    }

    /* 路由器原有类名到 v2 的映射，保留 v1 行为 */
    function button(label, cls, fn) {
        const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', fn);
        if (b.matches('.mg-action,.lg-btn,.mg-filter-chip,.mg-jack')) {
            b.classList.add('mw-button');
            if (b.matches('.mg-bench,.mg-node-apply')) b.dataset.variant = 'primary';
            if (b.matches('.primary-mint')) b.dataset.variant = 'positive';
            if (b.matches('.mg-log-clear,.primary-sakura')) b.dataset.variant = 'danger';
            if (b.matches('.mg-locate,.mg-node-apply')) b.dataset.size = 'large';
            if (b.matches('.mg-filter-chip')) b.dataset.size = 'small';
        }
        return b;
    }

    /* ---- 内置线性图标（24 网格，1.8 描边） ---- */
    const ICONS = {
        canopy:'M5.5 17.5C2 11 6.3 5.6 12 5c3.5-.3 6.2-1.3 8-2 1.3 9-1.4 16.9-9 17a7 7 0 0 1-3.2-.7M3 21 16.5 8M9.3 15l.1-4.7m.1 4.4 5.7.2',
        speed:'M4 18a10 10 0 1 1 16 0H4zM12 14l5-6M7 10l1 1M12 7v1M17.5 12.5l.7-.2',
        topology:'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
        activity:'M2 12h5l3-8 4 16 3-8h5',
        expand:'M4 9V5a1 1 0 0 1 1-1h4m6 0h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m6 0h4a1 1 0 0 0 1-1v-4',
        collapse:'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
        menu:'M4 6h16M4 12h16M4 18h16',
        sun:'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
        moon:'M20.5 14a8.7 8.7 0 0 1-10.6-10.6A8.8 8.8 0 1 0 20.5 14Z',
        monitor:'M3 4h18v13H3zM12 17v3M8 20h8',
        thermometer:'M14.5 13.2V5.5a2.5 2.5 0 0 0-5 0v7.7a4.5 4.5 0 1 0 5 0zM12 10v7M18 6h2m-2 4h1',
        terminal:'M4 4h16v16H4zM8 9l3 3-3 3m5 0h3',
        external:'M13 4h7v7M20 4l-9 9M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
        lite:'M4 17c-2-8 6-12 16-13 1 10-3 17-13 15M3 21 15 9M10 14v-4m0 4h5',
        refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
        port: 'M4 5h16v11H4zM8 16v3M16 16v3M8 9v3M11 9v3M13 9v3M16 9v3',
        cpu: 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
        memory: 'M3 8h18v8H3zM7 8v8M11 8v8M15 8v8M6 16v3M18 16v3',
        disk: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
        globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
        bolt: 'M13 3 5 14h6l-1 7 8-11h-6z',
        check: 'M5 12.5 10 17 19 7',
        trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
        locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3',
        filter: 'M4 5h16l-6 8v6l-4-2v-4z',
        more: 'M6 12h.01M12 12h.01M18 12h.01',
        save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6'
    };
    function icon(name, cls = 'mw-icon') {
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('class', cls);
        const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name] || ''); svg.append(p);
        return svg;
    }
    const asIcon = v => v == null ? null : (typeof v === 'string' ? icon(v) : v);

    function refreshIcon() { return icon('refresh', 'mw-icon mg-refresh-glyph'); }

    /* ---- Card & Subcard ---- */
    function card(title, extra, opts = {}) {
        const d = el('section', 'mw-card mg-glass mg-card');
        if (opts.tone) d.dataset.tone = opts.tone;
        if (opts.interactive) d.dataset.interactive = 'true';
        const ic = asIcon(opts.icon);
        const heading = opts.subtitle != null
            ? el('div', 'mw-card-heading', [el('h2', 'mw-card-title', title), el('p', 'mw-card-sub', opts.subtitle)])
            : el('h2', 'mw-card-title', title);
        const h = el('div', 'mg-head', [
            ic ? el('span', 'mw-card-icon', ic) : null,
            heading,
            extra ? el('div', 'mw-card-extra', extra) : null
        ]);
        d.append(h); return d;
    }

    function createCard(title, options = {}) {
        const element = card(title, options.headerAction, options);
        if (options.description != null) element.append(el('p', 'mw-card-copy', options.description));
        if (options.value != null) {
            const raw = String(options.value).trim();
            const value = el('p', 'mw-card-value', options.value);
            const isText = options.valueKind === 'text' || (!options.valueKind && !/^[-+]?\d[\d.,:\s/%]*$/.test(raw));
            if (isText) value.dataset.kind = 'text';
            if (options.unit) value.append(el('small', '', options.unit));
            if (options.trend) {
                const t = el('span', 'mw-trend', options.trend.text);
                t.dataset.dir = options.trend.dir || 'flat'; value.append(t);
            }
            element.append(value);
        }
        if (options.content) element.append(...[].concat(options.content));
        if (options.actions?.length) {
            const a = el('div', 'mw-actions', options.actions);
            if (options.footer !== false) { a.classList.add('mw-card-footer'); a.dataset.align = options.align || 'end'; }
            element.append(a);
        }
        return element;
    }

    function createSubcard(content, options = {}) {
        const d = el('div', options.className ? 'mw-subcard ' + options.className : 'mw-subcard', content);
        return d;
    }

    /* ---- Button ---- */
    function createButton(label, options = {}) {
        const content = [asIcon(options.icon), label].filter(v => v != null);
        const element = button(content.length === 1 ? content[0] : content, 'mg-action', event => {
            if (options.toggle) element.setAttribute('aria-pressed', String(element.getAttribute('aria-pressed') !== 'true'));
            if (options.onClick) options.onClick(event, element);
        });
        if (options.variant) element.dataset.variant = options.variant;
        if (options.size) element.dataset.size = options.size;
        if (options.ariaLabel) element.setAttribute('aria-label', options.ariaLabel);
        if (options.toggle) element.setAttribute('aria-pressed', String(Boolean(options.pressed)));
        element.disabled = Boolean(options.disabled);
        return element;
    }
    /* 异步操作：按钮显示转圈，结束后恢复 */
    async function withLoading(btn, task) {
        btn.dataset.loading = 'true'; btn.setAttribute('aria-busy', 'true');
        try { return await task(); } finally { delete btn.dataset.loading; btn.removeAttribute('aria-busy'); }
    }

    /* ---- Badge / Meter / Segmented ---- */
    function createBadge(text, options = {}) {
        const b = el('span', 'mw-badge', [options.dot ? el('span', 'mw-led') : null, text]);
        if (options.tone) b.dataset.tone = options.tone;
        return b;
    }
    function createMeter(value, options = {}) {
        const v = Math.max(0, Math.min(100, Number(value) || 0));
        const bar = el('span', 'mw-meter-bar'); bar.style.setProperty('--mw-value', v + '%');
        const track = el('div', 'mw-meter-track', bar);
        track.setAttribute('role', 'meter'); track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', '100'); track.setAttribute('aria-valuenow', String(v));
        if (options.label) track.setAttribute('aria-label', options.label);
        const m = el('div', 'mw-meter', [track, (options.left || options.right) ? el('div', 'mw-meter-row', [el('span', '', options.left || ''), el('span', '', options.right || '')]) : null]);
        m.dataset.tone = options.tone || (v >= 85 ? 'neg' : v >= 65 ? 'warn' : 'pos');
        m.update = nv => { const x = Math.max(0, Math.min(100, Number(nv) || 0)); bar.style.setProperty('--mw-value', x + '%'); track.setAttribute('aria-valuenow', String(x)); if (!options.tone) m.dataset.tone = x >= 85 ? 'neg' : x >= 65 ? 'warn' : 'pos'; };
        return m;
    }
    function createSegmented(items, options = {}) {
        const seg = el('div', 'mw-seg'); seg.setAttribute('role', 'group');
        if (options.ariaLabel) seg.setAttribute('aria-label', options.ariaLabel);
        items.forEach((label, i) => {
            const b = button(label, 'mw-button', () => {
                for (const x of seg.children) x.setAttribute('aria-pressed', String(x === b));
                if (options.onChange) options.onChange(i, label);
            });
            b.setAttribute('aria-pressed', String(i === (options.selected || 0)));
            seg.append(b);
        });
        return seg;
    }

    /* ---- Port tile ---- */
    function linkClass(up, speed) {
        if (!up) return 'off';
        if (!Number.isFinite(speed) || speed <= 0) return 'unknown';
        return speed >= 10000 ? 'ten' : speed >= 2500 ? 'multi' : speed >= 1000 ? 'giga' : speed >= 100 ? 'fast' : 'slow';
    }
    function symbol() {
        const wrap = el('span', 'mg-device-symbol mg-kind-port');
        wrap.setAttribute('aria-hidden', 'true'); wrap.append(icon('port')); return wrap;
    }
    function portButton(port, selected, onSelect) {
        const mbps = Number(port.speed), known = Number.isFinite(mbps) && mbps > 0;
        /* 统一短格式，避免 “1 Gb/s” 折行：1 Gbps / 2.5 Gbps / 100 Mbps */
        const short = mbps >= 1000 ? Number((mbps / 1000).toFixed(1)) + ' Gbps' : mbps + ' Mbps';
        const state = port.up ? '已连接' : '未连接', detail = port.up && known ? state + ' · ' + short : state;
        const led = el('span', 'mw-led'); led.setAttribute('aria-hidden', 'true');
        if (port.up) led.dataset.pulse = '';
        const head = el('span', 'mw-button-top', [el('b', 'mg-jack-label', port.label), port.up ? led : null]);
        const text = el('span', 'mg-jack-text mw-button-lines', [head, el('small', 'mg-jack-detail', port.up && known ? short : state)]);
        const emblem = el('span', 'mg-jack-emblem mw-button-iconbox', symbol());
        const b = button(el('span', 'mg-jack-inner', [emblem, text]), 'mg-jack mw-button-port', onSelect);
        b.dataset.link = String(!!port.up); b.dataset.speed = linkClass(port.up, mbps);
        b.setAttribute('aria-pressed', String(selected)); b.setAttribute('aria-label', port.label + '，' + detail);
        b.title = port.label + ' · ' + state + (port.up && known ? ' · 协商速率 ' + mbps + ' Mb/s' : ''); return b;
    }
    function createPortButton(port, options = {}) {
        const element = portButton(port, Boolean(options.pressed), () => {
            const selected = element.getAttribute('aria-pressed') !== 'true';
            element.setAttribute('aria-pressed', String(selected));
            if (options.onSelect) options.onSelect(selected, element);
        });
        return element;
    }
    /* 单选网口组：一次只选中一个 */
    function createPortGrid(ports, options = {}) {
        const grid = el('div', 'mw-port-grid');
        ports.forEach((p, i) => {
            const b = portButton(p, i === options.selected, () => {
                const on = b.getAttribute('aria-pressed') !== 'true';
                for (const x of grid.children) x.setAttribute('aria-pressed', 'false');
                b.setAttribute('aria-pressed', String(on));
                if (options.onSelect) options.onSelect(on ? p : null, b);
            });
            grid.append(b);
        });
        return grid;
    }

    return Object.freeze({
        createCard, createSubcard, createButton, createPortButton, createPortGrid,
        createBadge, createMeter, createSegmented, withLoading, refreshIcon, icon
    });
})();

return baseclass.extend(components);
