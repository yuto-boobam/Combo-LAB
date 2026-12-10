import { describe, expect, it } from 'vitest';
import { resolveNodeVisualStyle, countCornerFolds } from './nodeVisualStyle';
import type { NodeAttribute } from '../types';

const attr = (
  type: Exclude<
    NodeAttribute['type'],
    'characterLimited' | 'positionLimited' | 'other' | 'wallSplat' | 'stun'
  >,
): NodeAttribute => ({
  type,
});

const style = (moveName: string, attributes: NodeAttribute[] = []) =>
  resolveNodeVisualStyle(moveName, attributes);

describe('resolveNodeVisualStyle', () => {
  it('属性なしはすべてデフォルト', () => {
    expect(style('技')).toEqual({
      bodyColorKind: 'default',
      borderColorKind: 'default',
      borderWidth: 'normal',
      borderStyle: 'solid',
      hasDelay: false,
      hasComboEnd: false,
      hasCornerLimited: false,
      positionLimitedNote: null,
      hasPositionSwap: false,
    });
  });

  it('ガード単体は本体色がガードになる（枠線は自分の属性では変わらない）', () => {
    const result = style('技', [attr('guard')]);
    expect(result.bodyColorKind).toBe('guard');
    expect(result.borderColorKind).toBe('default');
    expect(result.borderWidth).toBe('normal');
    expect(result.borderStyle).toBe('solid');
  });

  it('空振りは点線枠になり、枠線を太くする（色は自分の属性では変わらない）', () => {
    const result = style('技', [attr('whiff')]);
    expect(result.bodyColorKind).toBe('whiff');
    expect(result.borderColorKind).toBe('default');
    expect(result.borderWidth).toBe('thick');
    expect(result.borderStyle).toBe('dashed');
  });

  it.each(['キャンセルラッシュ', '生ラッシュ'])(
    '技名が「%s」の場合、属性に関わらず本体色が固定で緑（rush）になる',
    (moveName) => {
      expect(style(moveName).bodyColorKind).toBe('rush');
      expect(style(moveName, [attr('guard')]).bodyColorKind).toBe('rush');
      expect(style(moveName, [attr('whiff')]).bodyColorKind).toBe('rush');
    },
  );

  it('技名が「キャンセルラッシュ」の場合のみ、カウンター/パニッシュカウンター属性が無ければ枠線色（≒接続線色）も緑になる', () => {
    expect(style('キャンセルラッシュ').borderColorKind).toBe('rush');
  });

  it('キャンセルラッシュにカウンター/パニッシュカウンター属性を付けると、緑ではなくその色を優先する（「カウンター時にキャンセルラッシュした」を表現するため）', () => {
    expect(style('キャンセルラッシュ', [attr('counter')]).borderColorKind).toBe('counter');
    expect(style('キャンセルラッシュ', [attr('punishCounter')]).borderColorKind).toBe('punishCounter');
    expect(style('キャンセルラッシュ', [attr('counter'), attr('punishCounter')]).borderColorKind).toBe(
      'punishCounter',
    );
    // 本体色は引き続きラッシュの緑のまま（カウンター等はあくまで枠線・接続線だけに影響する）
    expect(style('キャンセルラッシュ', [attr('counter')]).bodyColorKind).toBe('rush');
  });

  it('技名が「生ラッシュ」の場合は、本体色は緑になるが枠線色（≒接続線色）は通常のまま変わらない', () => {
    expect(style('生ラッシュ').borderColorKind).toBe('default');
    expect(style('生ラッシュ', [attr('counter')]).borderColorKind).toBe('counter');
  });

  it('カウンター単体は自分の枠線がカウンター色になる', () => {
    const result = style('技', [attr('counter')]);
    expect(result.borderColorKind).toBe('counter');
    expect(result.borderWidth).toBe('thick');
  });

  it('カウンター かつ パニッシュカウンターの場合はパニッシュカウンターを優先する', () => {
    const result = style('技', [attr('counter'), attr('punishCounter')]);
    expect(result.borderColorKind).toBe('punishCounter');
  });

  it('ラッシュ単体は自分の枠線がラッシュ色になる', () => {
    const result = style('技', [attr('rush')]);
    expect(result.borderColorKind).toBe('rush');
    expect(result.borderWidth).toBe('thick');
  });

  it('ラッシュ かつ カウンターの場合はカウンターを優先する', () => {
    const result = style('技', [attr('rush'), attr('counter')]);
    expect(result.borderColorKind).toBe('counter');
  });

  it('キャラ限定属性は本体色を状況限定（紫）にする', () => {
    const result = style('技', [{ type: 'characterLimited', note: 'ザンギエフ限定' }]);
    expect(result.bodyColorKind).toBe('situational');
    expect(result.borderColorKind).toBe('default');
  });

  it('位置限定(positionLimited)属性は本体色に影響せず、専用のpositionLimitedNoteにnoteを渡す（2026-10-04ユーザー要望：状況限の紫から独立させた）', () => {
    const result = style('技', [{ type: 'positionLimited', note: '画面端限定' }]);
    expect(result.bodyColorKind).toBe('default');
    expect(result.positionLimitedNote).toBe('画面端限定');
  });

  it('端限定(cornerLimited)属性は本体色に影響せず、hasCornerLimitedを立てる', () => {
    const result = style('技', [attr('cornerLimited')]);
    expect(result.bodyColorKind).toBe('default');
    expect(result.hasCornerLimited).toBe(true);
  });

  it('situational属性単体でも本体色が状況限定（紫）になる', () => {
    const result = style('技', [attr('situational')]);
    expect(result.bodyColorKind).toBe('situational');
  });

  it('ガード かつ 状況限定の場合はガードを優先する', () => {
    const result = style('技', [attr('guard'), { type: 'characterLimited', note: 'メモ' }]);
    expect(result.bodyColorKind).toBe('guard');
  });

  it('空振り かつ 状況限定の場合は空振りを優先する', () => {
    const result = style('技', [attr('whiff'), { type: 'characterLimited', note: 'メモ' }]);
    expect(result.bodyColorKind).toBe('whiff');
  });

  it('ディレイ属性はhasDelayを立てるが、色には影響しない', () => {
    const result = style('技', [attr('delay')]);
    expect(result.hasDelay).toBe(true);
    expect(result.bodyColorKind).toBe('default');
  });

  it('コンボ終了属性はhasComboEndを立てるが、色には影響しない', () => {
    const result = style('技', [attr('comboEnd')]);
    expect(result.hasComboEnd).toBe(true);
    expect(result.bodyColorKind).toBe('default');
  });
});

describe('countCornerFolds（角のリボンの本数。nodeSizing.tsのノード幅拡張で使う）', () => {
  it('何も無ければ0', () => {
    expect(countCornerFolds([])).toBe(0);
  });

  it('コンボ終了だけなら1', () => {
    expect(countCornerFolds([attr('comboEnd')])).toBe(1);
  });

  it('コンボ終了＋端限定なら2', () => {
    expect(countCornerFolds([attr('comboEnd'), attr('cornerLimited')])).toBe(2);
  });

  it('端限定と位置限定は同時に起こらない前提のため、両方あってもまとめて1と数える', () => {
    expect(
      countCornerFolds([attr('cornerLimited'), { type: 'positionLimited', note: '画面中央限定' }]),
    ).toBe(1);
  });

  it('ディレイも同じ見た目（角の折り目）に統一したため、他と合わせて数える（2026-10-07ユーザー要望）', () => {
    expect(countCornerFolds([attr('delay')])).toBe(1);
    expect(countCornerFolds([attr('delay'), attr('comboEnd'), attr('cornerLimited')])).toBe(3);
  });
});
