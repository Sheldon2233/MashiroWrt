'use strict';
'require baseclass';

const controls = new WeakMap();
const openMenus = new WeakMap();
const themedDocuments = new WeakSet();
let nextMenu = 0;

function setValue(select, value) {
    select.value = value;
    controls.get(select)?.sync();
}

function close(doc) {
    openMenus.get(doc)?.();
}

function labelOf(select) {
    const doc = select.ownerDocument;
    const labels = select.getAttribute('aria-labelledby')?.split(/s+/)
        .map(id => doc.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
    return select.getAttribute('aria-label') || labels ||
        Array.from(select.labels || [], label => label.textContent.trim()).join(' ') ||
        select.title || '选项';
}

function wrap(select, cls, chevron) {
    if (controls.has(select)) return controls.get(select).wrap;
    const doc = select.ownerDocument, view = doc.defaultView;
    const wrapper = doc.createElement('span');
    wrapper.className = ['mg-select-wrap', cls].filter(Boolean).join(' ');
    if (select.multiple || select.size > 1) {
        wrapper.append(select);
        return wrapper;
    }

    const name = labelOf(select);
    const trigger = doc.createElement('span');
    const caption = doc.createElement('span');
    const menuId = 'mg-select-menu-' + (++nextMenu);
    trigger.className = 'mg-select-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-label', name);
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    caption.className = 'mg-select-caption';
    trigger.append(caption, chevron);
    wrapper.append(select, trigger);
    const tabIndex = select.tabIndex >= 0 ? select.tabIndex : 0;
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.dataset.mgSelectSource = '';

    let menu = null, controller = null, active = -1, items = [];
    let query = '', lastKey = 0;

    function closeMenu() {
        if (!menu) return;
        controller?.abort();
        if (typeof menu.hidePopover === 'function' && menu.matches(':popover-open')) menu.hidePopover();
        menu.remove();
        menu = null;
        items = [];
        query = '';
        trigger.setAttribute('aria-expanded', 'false');
        trigger.removeAttribute('aria-controls');
        trigger.removeAttribute('aria-activedescendant');
        openMenus.delete(doc);
    }

    function place() {
        if (!trigger.isConnected || !trigger.getClientRects().length) { closeMenu(); return; }
        const box = trigger.getBoundingClientRect(), viewport = view.visualViewport;
        const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
        const width = viewport?.width || view.innerWidth, height = viewport?.height || view.innerHeight;
        const pad = 8, gap = 6;
        const above = box.top - top - pad - gap, below = top + height - pad - gap - box.bottom;
        const desired = Math.min(248, menu.scrollHeight + 2);
        const goesUp = below < desired && above > below;
        const maxHeight = Math.max(24, Math.min(248, goesUp ? above : below));
        const menuWidth = Math.min(Math.max(156, box.width), width - 2 * pad);
        menu.style.width = menuWidth + 'px';
        menu.style.left = Math.round(Math.max(left + pad, Math.min(box.left, left + width - pad - menuWidth))) + 'px';
        menu.style.maxHeight = maxHeight + 'px';
        const nextTop = goesUp ? box.top - gap - Math.min(menu.offsetHeight, maxHeight) : box.bottom + gap;
        menu.style.top = Math.round(Math.max(top + pad, Math.min(nextTop, top + height - pad - menu.offsetHeight))) + 'px';
    }

    function highlight(index) {
        active = index;
        const selected = items.find(item => item.index === index);
        for (const item of items) item.node.toggleAttribute('data-active', item === selected);
        if (selected) {
            trigger.setAttribute('aria-activedescendant', selected.node.id);
            const row = selected.node, start = row.offsetTop;
            if (start < menu.scrollTop) menu.scrollTop = start;
            else if (start + row.offsetHeight > menu.scrollTop + menu.clientHeight)
                menu.scrollTop = start + row.offsetHeight - menu.clientHeight;
        } else trigger.removeAttribute('aria-activedescendant');
    }

    function buildMenu() {
        const options = Array.from(select.options);
        const root = doc.createDocumentFragment();
        items = [];
        let optgroup = null, list = root;
        options.forEach((option, index) => {
            const parent = option.parentElement;
            if (option.hidden || (parent !== select && parent.hidden)) return;
            if (parent !== optgroup) {
                optgroup = parent;
                list = root;
                if (parent.tagName === 'OPTGROUP') {
                    const section = doc.createElement('div'), heading = doc.createElement('span');
                    section.className = 'mg-select-optgroup';
                    section.setAttribute('role', 'group');
                    section.setAttribute('aria-label', parent.label);
                    heading.textContent = parent.label;
                    heading.setAttribute('aria-hidden', 'true');
                    section.append(heading);
                    root.append(section);
                    list = section;
                }
            }
            const node = doc.createElement('div'), text = doc.createElement('span');
            const disabled = option.disabled || (parent !== select && parent.disabled);
            node.id = menuId + '-' + index;
            node.className = 'mg-select-option';
            node.setAttribute('role', 'option');
            node.setAttribute('aria-selected', String(index === select.selectedIndex));
            if (disabled) node.setAttribute('aria-disabled', 'true');
            text.textContent = option.label;
            node.append(text);
            list.append(node);
            items.push({index, node, disabled, label: option.label});
        });
        menu.replaceChildren(root);
    }

    function sync() {
        const text = select.selectedOptions[0]?.label || '—';
        caption.textContent = text;
        trigger.title = text;
        const disabled = select.matches(':disabled') || !select.options.length;
        wrapper.hidden = select.hidden || select.style.display === 'none';
        trigger.tabIndex = disabled ? -1 : tabIndex;
        trigger.setAttribute('aria-disabled', String(disabled));
        if (menu) {
            if (disabled || wrapper.hidden) { closeMenu(); return; }
            buildMenu();
            highlight(items.find(x => !x.disabled && x.index === active)?.index ?? select.selectedIndex);
            place();
        }
    }

    function choose(index) {
        const item = items.find(option => option.index === index && !option.disabled);
        if (!item || select.matches(':disabled')) return;
        const changed = select.selectedIndex !== index;
        select.selectedIndex = index;
        closeMenu();
        sync();
        if (changed) {
            select.dispatchEvent(new view.Event('input', {bubbles: true}));
            select.dispatchEvent(new view.Event('change', {bubbles: true}));
        }
    }

    function openMenu() {
        if (trigger.getAttribute('aria-disabled') === 'true') return;
        close(doc);
        openMenus.set(doc, closeMenu);
        menu = doc.createElement('div');
        menu.id = menuId;
        menu.className = 'mg-select-menu';
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('aria-label', name);
        menu.dir = view.getComputedStyle(trigger).direction;
        const canPopover = typeof menu.showPopover === 'function';
        if (canPopover) menu.setAttribute('popover', 'manual');
        doc.body.append(menu);
        buildMenu();
        if (canPopover) menu.showPopover();
        trigger.setAttribute('aria-expanded', 'true');
        trigger.setAttribute('aria-controls', menuId);
        place();
        if (!menu) return;
        highlight(items.find(x => x.index === select.selectedIndex && !x.disabled)?.index ??
            items.find(x => !x.disabled)?.index ?? -1);
        controller = new view.AbortController();
        const {signal} = controller;
        doc.addEventListener('pointerdown', event => {
            if (!wrapper.contains(event.target) && !menu.contains(event.target)) closeMenu();
        }, {capture: true, signal});
        doc.addEventListener('focusin', event => {
            if (!wrapper.contains(event.target) && !menu.contains(event.target)) closeMenu();
        }, {signal});
        doc.addEventListener('scroll', event => {
            if (event.target !== menu && !menu.contains(event.target)) place();
        }, {capture: true, passive: true, signal});
        view.addEventListener('resize', place, {passive: true, signal});
        view.visualViewport?.addEventListener('resize', place, {passive: true, signal});
        view.visualViewport?.addEventListener('scroll', place, {passive: true, signal});
        menu.addEventListener('mousedown', event => {
            if (event.target.closest('.mg-select-option')) event.preventDefault();
        });
        menu.addEventListener('pointermove', () => menu?.removeAttribute('data-keyboard'));
        menu.addEventListener('click', event => {
            const item = items.find(option => option.node === event.target.closest('.mg-select-option'));
            if (item) choose(item.index);
        });
    }

    trigger.addEventListener('click', () => menu ? closeMenu() : openMenu());
    trigger.addEventListener('keydown', event => {
        const key = event.key;
        if (key === 'Tab') { closeMenu(); return; }
        if (key === 'Escape' && menu) { event.preventDefault(); event.stopPropagation(); closeMenu(); return; }
        const character = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing;
        if (!['Enter',' ','ArrowUp','ArrowDown','Home','End'].includes(key) && !character) return;
        event.preventDefault();
        if (!menu) {
            openMenu();
            if (!menu || key === 'Enter' || key === ' ') return;
        }
        menu.setAttribute('data-keyboard','');
        if (key === 'Enter' || key === ' ') { choose(active); return; }
        const enabled = items.filter(item => !item.disabled);
        if (!enabled.length) return;
        const index = enabled.findIndex(item => item.index === active);
        if (key === 'Home') highlight(enabled[0].index);
        else if (key === 'End') highlight(enabled[enabled.length - 1].index);
        else if (key === 'ArrowDown' || key === 'ArrowUp') {
            const next = Math.max(0, Math.min(enabled.length - 1, index + (key === 'ArrowDown' ? 1 : -1)));
            highlight(enabled[next].index);
        } else if (character) {
            const now = Date.now();
            query = (now - lastKey > 650 ? '' : query) + key.toLocaleLowerCase();
            lastKey = now;
            const match = enabled.find(item => item.label.toLocaleLowerCase().startsWith(query));
            if (match) highlight(match.index);
        }
    });
    select.addEventListener('input', sync);
    select.addEventListener('change', sync);
    select.addEventListener('focus', () => trigger.focus({preventScroll: true}));
    const watcher = new view.MutationObserver(sync);
    watcher.observe(select, {attributes:true, childList:true, characterData:true, subtree:true});
    controls.set(select, {wrap:wrapper,sync});
    sync();
    return wrapper;
}

function paintRange(input) {
    const min = input.min === '' ? 0 : Number(input.min), max = input.max === '' ? 100 : Number(input.max);
    const fraction = max > min ? (input.valueAsNumber - min) / (max - min) : 0;
    input.style.setProperty('--range-pos', Math.max(0, Math.min(1, fraction || 0)) * 100 + '%');
}

function themeDocument(doc, icon) {
    if (!doc.body || themedDocuments.has(doc)) return;
    themedDocuments.add(doc);
    const selector = 'select:not([data-mg-select-source]):not([multiple]),input[type="range"]';
    function enhance(node) {
        if (node.nodeType !== 1) return;
        const elements = [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)];
        for (const input of elements) {
            if (input.tagName === 'INPUT') { paintRange(input); continue; }
            if (input.size > 1 || input.hidden || input.matches('.select2-hidden-accessible,.selectized,.tomselected') ||
                !input.getClientRects().length) continue;
            const parent = input.parentNode, next = input.nextSibling;
            const menu = wrap(input, 'mg-embedded-select', icon());
            parent.insertBefore(menu, next);
        }
    }
    const watch = new doc.defaultView.MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) enhance(node);
    });
    enhance(doc.body);
    watch.observe(doc.body, {childList:true,subtree:true});
    doc.addEventListener('input', event => {
        if (event.target.matches?.('input[type="range"]')) paintRange(event.target);
    });
    doc.defaultView.addEventListener('pagehide', event => {
        if (!event.persisted) watch.disconnect();
        close(doc);
    });
}

return baseclass.extend({wrap,setValue,close,themeDocument});
