// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BadgeMount, GAP_BELOW_PX } from './mount';

/**
 * happy-dom has no layout engine, so fake it: the panel sits `pull` px under the header
 * (negative margin), and everything after the header flows below the badge's margin box.
 */
let mount: BadgeMount;
let panel: HTMLElement;
const HEADER_BOTTOM = 60;
let badgeHeight = 30;
let pull = 0;

function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON() {} } as DOMRect;
}

beforeEach(() => {
  document.body.innerHTML = '<div id="main"><header></header><div id="panel"></div></div>';
  panel = document.querySelector('#panel')!;
  mount = new BadgeMount();
  const host = mount.host;
  const badgeTop = HEADER_BOTTOM + 6;
  host.getBoundingClientRect = () => rect(badgeTop, badgeHeight);
  panel.getBoundingClientRect = () => {
    const margin = parseFloat(host.style.marginBottom) || 0;
    return rect(badgeTop + badgeHeight + margin - pull, 500);
  };
});

afterEach(() => mount.destroy());

describe('BadgeMount.reserveSpace', () => {
  it('keeps a gap below the badge in normal flow', () => {
    pull = 0;
    mount.place(document.querySelector('header')!);
    expect(mount.host.style.marginBottom).toBe(`${GAP_BELOW_PX}px`);
    const gap = panel.getBoundingClientRect().top - mount.host.getBoundingClientRect().bottom;
    expect(gap).toBe(GAP_BELOW_PX);
  });

  it('pushes a panel that is pulled up under the header fully below the badge', () => {
    pull = 20;
    mount.place(document.querySelector('header')!);
    expect(panel.getBoundingClientRect().top).toBeGreaterThanOrEqual(mount.host.getBoundingClientRect().bottom);
  });

  it('stays correct when the badge grows (expanded) and shrinks (collapsed)', () => {
    pull = 20;
    mount.place(document.querySelector('header')!);
    badgeHeight = 160;
    mount.reserveSpace();
    expect(panel.getBoundingClientRect().top - mount.host.getBoundingClientRect().bottom).toBe(GAP_BELOW_PX);
    badgeHeight = 30;
    mount.reserveSpace();
    expect(panel.getBoundingClientRect().top - mount.host.getBoundingClientRect().bottom).toBe(GAP_BELOW_PX);
  });

  it('is stable: a second call changes nothing', () => {
    pull = 12;
    mount.place(document.querySelector('header')!);
    const before = mount.host.style.marginBottom;
    mount.reserveSpace();
    expect(mount.host.style.marginBottom).toBe(before);
  });

  it('sets the host fully opaque', () => {
    expect(mount.host.getAttribute('style')).toContain('opacity: 1');
  });
});
