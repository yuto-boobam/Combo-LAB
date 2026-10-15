// src/utils/nodeSizing.test.ts

import { describe, expect, it } from 'vitest';
import {
  nodeWidthFor,
  NODE_WIDTH,
  NODE_DEFAULT_HEIGHT,
  CORNER_FOLD_EXTRA_WIDTH_PER_BADGE,
  CORNER_FOLD_SIZE,
  minHeightForCornerFolds,
} from './nodeSizing';
import type { MoveNode } from '../types';

function makeNode(overrides: Partial<MoveNode> = {}): MoveNode {
  return {
    id: 'n',
    moveName: '弱P',
    attributes: [],
    specialNote: '',
    branchStats: null,
    createdBy: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    children: [],
    ...overrides,
  };
}

describe('nodeWidthFor', () => {
  it('短い技名は基本サイズ(NODE_WIDTH)のまま', () => {
    expect(nodeWidthFor(makeNode({ moveName: '弱P' }))).toBe(NODE_WIDTH);
  });

  it('基本サイズに収まらない長い技名は、収まるだけ幅が広がる', () => {
    const width = nodeWidthFor(makeNode({ moveName: 'ODグラン・フェッチ' }));
    expect(width).toBeGreaterThan(NODE_WIDTH);
  });

  it('同じ技名でも短い呼び名(displayName)が設定されていれば、そちらを基準に幅を計算する', () => {
    const withoutDisplayName = nodeWidthFor(makeNode({ moveName: 'ODグラン・フェッチ' }));
    const withDisplayName = nodeWidthFor(
      makeNode({ moveName: 'ODグラン・フェッチ', displayName: '弱P' }),
    );
    expect(withDisplayName).toBe(NODE_WIDTH);
    expect(withDisplayName).toBeLessThan(withoutDisplayName);
  });

  it('「｜」で手動改行した技名は、各行のうち最も幅が必要な行だけを基準にする（全体の長さでは広がらない）', () => {
    // 「あいうえおかきくけこ」を丸ごと1行に収める場合に必要な幅より、
    // 「｜」で2行に分けた場合の方が狭くなるはず
    const oneLine = nodeWidthFor(makeNode({ moveName: 'あいうえおかきくけこ' }));
    const twoLines = nodeWidthFor(makeNode({ moveName: 'あいうえお｜かきくけこ' }));
    expect(twoLines).toBeLessThan(oneLine);
  });

  it('実キャラのノードは、特殊記入(specialNote)があっても常時テキスト表示をしない（ノード全体のホバーで見せるため）ので追加幅は乗らない（2026-10-13ユーザー要望：ディレイに限らず常時表示は不要）', () => {
    const withoutNote = nodeWidthFor(makeNode({ moveName: 'ODグラン・フェッチ' }));
    const withNote = nodeWidthFor(makeNode({ moveName: 'ODグラン・フェッチ', specialNote: 'ディレイ2F' }));
    expect(withNote).toBe(withoutNote);
  });

  it('チュートリアル用ノードは、specialNoteを引き続き常時テキストで表示するため追加幅が乗る', () => {
    const withoutNote = nodeWidthFor(makeNode({ id: 'tut-node-1', moveName: 'ODグラン・フェッチ' }));
    const withNote = nodeWidthFor(
      makeNode({ id: 'tut-node-1', moveName: 'ODグラン・フェッチ', specialNote: 'ディレイ2F' }),
    );
    expect(withNote).toBeGreaterThan(withoutNote);
  });

  it('チュートリアル用ノード(id: "tut-node-"始まり)は追加幅が乗る', () => {
    const normal = nodeWidthFor(makeNode({ id: 'n', moveName: '弱P' }));
    const tutorial = nodeWidthFor(makeNode({ id: 'tut-node-1', moveName: '弱P' }));
    expect(tutorial).toBeGreaterThan(normal);
  });

  it('角のリボン（コンボ終了・端限定・位置限定）が付くノードは、技名と重ならないよう個数ぶん幅が広がる（2026-10-07ユーザー要望）', () => {
    const none = nodeWidthFor(makeNode({ moveName: '弱P' }));
    const oneFold = nodeWidthFor(makeNode({ moveName: '弱P', attributes: [{ type: 'comboEnd' }] }));
    const twoFolds = nodeWidthFor(
      makeNode({ moveName: '弱P', attributes: [{ type: 'comboEnd' }, { type: 'cornerLimited' }] }),
    );
    expect(oneFold).toBe(none + CORNER_FOLD_EXTRA_WIDTH_PER_BADGE);
    expect(twoFolds).toBe(none + CORNER_FOLD_EXTRA_WIDTH_PER_BADGE * 2);
  });

  it('端限定と位置限定は同時に起こらない前提のため、両方登録されていてもリボン1本ぶんの幅しか広げない', () => {
    const both = nodeWidthFor(
      makeNode({
        moveName: '弱P',
        attributes: [
          { type: 'cornerLimited' },
          { type: 'positionLimited', note: '画面中央限定' },
        ],
      }),
    );
    const none = nodeWidthFor(makeNode({ moveName: '弱P' }));
    expect(both).toBe(none + CORNER_FOLD_EXTRA_WIDTH_PER_BADGE);
  });
});

describe('minHeightForCornerFolds（角の折り目はどれだけ重なってもノードの高さを広げない）', () => {
  it('折り目の数に関わらず常にNODE_DEFAULT_HEIGHTのまま（2026-10-09ユーザー指摘：2本目以降のリボンは縦方向ではなく真横に重ねる実装にしたため、高さを広げる必要がなくなった）', () => {
    expect(minHeightForCornerFolds()).toBe(NODE_DEFAULT_HEIGHT);
  });
});

describe('CORNER_FOLD_SIZE（角の三角形の横方向の長さ）', () => {
  it('正の値である（縦方向はノードの実際の高さいっぱいになるため、この値は横方向にのみ影響する）', () => {
    expect(CORNER_FOLD_SIZE).toBeGreaterThan(0);
  });
});
