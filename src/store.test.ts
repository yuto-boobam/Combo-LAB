import { describe, expect, it, beforeEach } from 'vitest';
import { useAppStore, migrateLegacyCharacter } from './store';
import type { Character, ComboTree, MoveNode, OkizemeNode } from './types';
import { createInitialCharacterRoster } from './data/characterRoster';
import { buildGroupView } from './lib/tree';
import { findNodeInComboTrees } from './utils/comboTreeSearch';
import { TUTORIAL_CHARACTER_ID, createTutorialCharacter } from './data/tutorialCharacter';
import { DEFAULT_BRANCH_STATS } from './utils/branchStatsDefaults';

function getCharacter(id: string): Character {
  const character = useAppStore.getState().characters.find((c) => c.id === id);
  if (!character) throw new Error(`character not found: ${id}`);
  return character;
}

function findNodeByMoveNameOrNull(root: MoveNode, moveName: string): MoveNode | null {
  if (root.moveName === moveName) return root;
  for (const child of root.children) {
    const found = findNodeByMoveNameOrNull(child, moveName);
    if (found) return found;
  }
  return null;
}

function findNodeByMoveName(root: MoveNode, moveName: string): MoveNode {
  const found = findNodeByMoveNameOrNull(root, moveName);
  if (!found) throw new Error(`node not found: ${moveName}`);
  return found;
}

describe('migrateLegacyCharacter（保存済みデータの読み込み時スキーマ移行）', () => {
  function makeMinimalCharacter(comboTrees: ComboTree[]): Character {
    return {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      namedComboGroups: [],
      comboTrees,
    } as unknown as Character;
  }

  it('startingMoveOptionsが旧形式(string[])で保存されていても、新形式(string[][])に補正する（クラッシュ修正）', () => {
    // 2026-08-30にstring[]→string[][]へ型変更する前に保存されたデータを模した状態。
    // 移行前は`chain.join(...)`のような新形式前提のコードが文字列に対して呼ばれて
    // クラッシュし、キャラ選択直後に画面が真っ白になる不具合の原因だった
    const legacyRoot = {
      id: 'root',
      moveName: '中攻撃',
      attributes: [],
      specialNote: '',
      branchStats: null,
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      startingMoveOptions: ['弱P', '弱K'], // 旧形式
    } as unknown as MoveNode;
    const character = makeMinimalCharacter([{ id: 't1', label: '中攻撃', root: legacyRoot }]);

    const migrated = migrateLegacyCharacter(character);

    expect(migrated.comboTrees[0].root.startingMoveOptions).toEqual([['弱P'], ['弱K']]);
  });

  it('branchStats.startingMoveNameが旧フィールド(単数)で保存されていても、startingMoveNamesへ引き継ぐ', () => {
    const legacyRoot = {
      id: 'root',
      moveName: '中攻撃',
      attributes: [],
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      startingMoveOptions: [['弱P'], ['弱K']],
      children: [
        {
          id: 'leaf',
          moveName: '中P',
          attributes: [],
          specialNote: '',
          createdBy: '',
          createdAt: '2026-01-01T00:00:00.000Z',
          children: [],
          branchStats: { startingMoveName: '弱K' }, // 旧フィールド(単数)
        },
      ],
    } as unknown as MoveNode;
    const character = makeMinimalCharacter([{ id: 't1', label: '中攻撃', root: legacyRoot }]);

    const migrated = migrateLegacyCharacter(character);

    expect(migrated.comboTrees[0].root.children[0].branchStats?.startingMoveNames).toEqual(['弱K']);
  });

  it('isDamageAutoSynced等を持たない旧データは、値が入っている欄はfalse（固定）、未入力の欄はtrueに補正する（2026-09-29追加）', () => {
    const legacyRoot = {
      id: 'root',
      moveName: '中攻撃',
      attributes: [],
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      // isXAutoSynced系を一切持たない旧branchStats。damageだけ値が入っている
      branchStats: { damage: 3420, dGaugeChange: null, opponentDGaugeChip: null, saGaugeGain: null },
    } as unknown as MoveNode;
    const character = makeMinimalCharacter([{ id: 't1', label: '中攻撃', root: legacyRoot }]);

    const migrated = migrateLegacyCharacter(character);
    const branchStats = migrated.comboTrees[0].root.branchStats!;

    expect(branchStats.isDamageAutoSynced).toBe(false); // 既に値が入っているので固定扱いを維持
    expect(branchStats.isOpponentDGaugeChipAutoSynced).toBe(true); // 未入力なので自動追従のまま
    expect(branchStats.isDGaugeChangeAutoSynced).toBe(true);
    expect(branchStats.isSaGaugeGainAutoSynced).toBe(true);
  });

  it('旧canOkizeme（起き攻め可能）がtrueの旧データも、意味が反転したokizemeUnavailable（置き攻め不可）へは引き継がずfalse（デフォルト）になる。isThrowRange（投げ間合い）は読み捨てる（2026-10-09の仕様変更）', () => {
    const legacyRoot = {
      id: 'root',
      moveName: '中攻撃',
      attributes: [],
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      // isThrowRange/canOkizeme廃止前の旧branchStats。canOkizeme: trueのまま単純に
      // okizemeUnavailableへ流用すると「可能」が「不可」に意味反転してしまうため、
      // 引き継がずデフォルト値(false)になることを確認する
      branchStats: { isThrowRange: true, canOkizeme: true },
    } as unknown as MoveNode;
    const character = makeMinimalCharacter([{ id: 't1', label: '中攻撃', root: legacyRoot }]);

    const migrated = migrateLegacyCharacter(character);
    const branchStats = migrated.comboTrees[0].root.branchStats!;

    expect(branchStats.okizemeUnavailable).toBe(false);
    expect(branchStats).not.toHaveProperty('isThrowRange');
  });

  it('isOkizemeFromLibrary/linkedOkizemeNodeRefを持たない旧データは、false/nullのデフォルト（＝従来通りの「特別」扱い）に補正される（2026-10-09追加）', () => {
    const legacyRoot = {
      id: 'root',
      moveName: '中攻撃',
      attributes: [],
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      branchStats: { damage: 1000 }, // isOkizemeFromLibrary/linkedOkizemeNodeRefを一切持たない旧データ
    } as unknown as MoveNode;
    const character = makeMinimalCharacter([{ id: 't1', label: '中攻撃', root: legacyRoot }]);

    const migrated = migrateLegacyCharacter(character);
    const branchStats = migrated.comboTrees[0].root.branchStats!;

    expect(branchStats.isOkizemeFromLibrary).toBe(false);
    expect(branchStats.linkedOkizemeNodeRef).toBeNull();
  });

  it('isOkizemeFromLibrary/linkedOkizemeNodeRefを既に持つデータはそのまま通す', () => {
    const legacyRoot = {
      id: 'root',
      moveName: '中攻撃',
      attributes: [],
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      branchStats: {
        damage: 1000,
        isOkizemeFromLibrary: true,
        linkedOkizemeNodeRef: { treeId: 'tree1', nodeId: 'node1' },
      },
    } as unknown as MoveNode;
    const character = makeMinimalCharacter([{ id: 't1', label: '中攻撃', root: legacyRoot }]);

    const migrated = migrateLegacyCharacter(character);
    const branchStats = migrated.comboTrees[0].root.branchStats!;

    expect(branchStats.isOkizemeFromLibrary).toBe(true);
    expect(branchStats.linkedOkizemeNodeRef).toEqual({ treeId: 'tree1', nodeId: 'node1' });
  });
});

describe('restoreCharacters', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('idが一致するキャラのみ上書きし、名前が保持される', () => {
    const target = useAppStore.getState().characters[0];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        name: target.name,
        imageUrl: 'https://example.com/a.png',
        moveList: [{ id: 'm1', name: '波動拳', category: 'special' }],
        comboTrees: [
          {
            id: 't1',
            label: '小P始動',
            root: {
              id: 'root1',
              moveName: '小P',
              attributes: [],
              specialNote: '',
              branchStats: null,
              createdBy: '',
              createdAt: '2026-01-01T00:00:00.000Z',
              children: [],
            },
          },
        ],
        createdBy: 'someone',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const updated = getCharacter(target.id);
    expect(updated.imageUrl).toBe('https://example.com/a.png');
    expect(updated.moveList).toHaveLength(1);
    expect(updated.comboTrees).toHaveLength(1);
    expect(updated.comboTrees[0].root.moveName).toBe('小P');
  });

  it('一致しないidのキャラは変更されない', () => {
    const before = useAppStore.getState().characters;
    const untouchedId = before[1].id;
    const before1 = getCharacter(untouchedId);

    useAppStore.getState().restoreCharacters([
      {
        id: 'not-a-real-character-id',
        name: 'ゴースト',
        comboTrees: [],
        moveList: [],
      },
    ]);

    const after1 = getCharacter(untouchedId);
    expect(after1).toEqual(before1);
  });

  it('壊れた/欠けたフィールドがあっても落ちずに正規化される', () => {
    const target = useAppStore.getState().characters[2];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        // name欠如 -> fallbackのnameを維持
        moveList: [
          { id: 'x', name: '', category: 'special' }, // 名前が空 -> 除外される
          { id: 'y', name: '龍巻旋風脚', category: 'not-a-real-category' as never },
        ],
        comboTrees: [
          { id: 'bad-tree' } as never, // rootが無い -> 除外される
        ],
      },
    ]);

    const updated = getCharacter(target.id);
    expect(updated.name).toBe(target.name);
    expect(updated.moveList).toHaveLength(1);
    expect(updated.moveList[0].name).toBe('龍巻旋風脚');
    expect(updated.moveList[0].category).toBe('unique'); // 不正なカテゴリはuniqueにフォールバック
    expect(updated.comboTrees).toHaveLength(0);
  });

  it('技マスタのhasSpecialVariant/specialVariantOptions/finishesComboOnSelect/strengthModeがインポート時に消えない', () => {
    const target = useAppStore.getState().characters[3];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        moveList: [
          {
            id: 'beam',
            name: 'ビーム',
            category: 'special',
            hasSpecialVariant: true,
            specialVariantOptions: ['ビームレベル2', 'ビームレベル3', 'ビームレベル4'],
            finishesComboOnSelect: true,
            strengthMode: 'level',
          },
          { id: 'normal-move', name: '波動拳', category: 'special' }, // 特殊性能なしの技は影響なし
        ],
        comboTrees: [],
      },
    ]);

    const updated = getCharacter(target.id);
    const beam = updated.moveList.find((move) => move.id === 'beam');
    expect(beam?.hasSpecialVariant).toBe(true);
    expect(beam?.specialVariantOptions).toEqual(['ビームレベル2', 'ビームレベル3', 'ビームレベル4']);
    expect(beam?.finishesComboOnSelect).toBe(true);
    expect(beam?.strengthMode).toBe('level');

    const normalMove = updated.moveList.find((move) => move.id === 'normal-move');
    expect(normalMove?.hasSpecialVariant).toBeUndefined();
    expect(normalMove?.specialVariantOptions).toBeUndefined();
    expect(normalMove?.finishesComboOnSelect).toBeUndefined();
    expect(normalMove?.strengthMode).toBeUndefined();
  });

  it('旧hasFlatVariants: trueで保存された技マスタは、インポート時にstrengthMode: "level"へ移行される', () => {
    const target = useAppStore.getState().characters[3];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        moveList: [
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 旧スキーマの下書きデータを模す
          { id: 'beam', name: 'ビーム', category: 'special', hasFlatVariants: true } as any,
        ],
        comboTrees: [],
      },
    ]);

    const updated = getCharacter(target.id);
    const beam = updated.moveList.find((move) => move.id === 'beam');
    expect(beam?.strengthMode).toBe('level');
  });

  it('ノードのgroupIdとキャラのnamedComboGroupsがインポート時に消えない', () => {
    const target = useAppStore.getState().characters[4];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        moveList: [],
        namedComboGroups: [{ id: 'g1', name: 'コンボA' }],
        comboTrees: [
          {
            id: 't1',
            label: '小P始動',
            root: {
              id: 'root1',
              moveName: '小P',
              attributes: [],
              specialNote: '',
              branchStats: null,
              createdBy: '',
              createdAt: '2026-01-01T00:00:00.000Z',
              groupId: 'g1',
              children: [
                {
                  id: 'child1',
                  moveName: '中K',
                  attributes: [],
                  specialNote: '',
                  branchStats: null,
                  createdBy: '',
                  createdAt: '2026-01-01T00:00:00.000Z',
                  groupId: 'g1',
                  children: [],
                },
              ],
            },
          },
        ],
      },
    ]);

    const updated = getCharacter(target.id);
    expect(updated.namedComboGroups).toEqual([{ id: 'g1', name: 'コンボA' }]);

    const tree = updated.comboTrees.find((t) => t.id === 't1')!;
    expect(tree.root.groupId).toBe('g1');
    expect(tree.root.children[0].groupId).toBe('g1');
  });
});

describe('生ラッシュ/キャンセルラッシュに続く技への「ラッシュ」属性の自動付与', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('addChildNode: 親が「キャンセルラッシュ」なら、新しい子(通常技)に自動でrush属性が付く', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, 'キャンセルラッシュ');
    const followUpId = store.addChildNode(characterId, treeId, rushId, '中P');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    const followUp = findNodeByMoveName(tree.root, '中P');
    expect(followUp.id).toBe(followUpId);
    expect(followUp.attributes).toEqual([{ type: 'rush' }]);
  });

  it('addChildNode: 親が「生ラッシュ」でも同様にrush属性が付く', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, '生ラッシュ');
    store.addChildNode(characterId, treeId, rushId, '中P');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '中P').attributes).toEqual([{ type: 'rush' }]);
  });

  it('addChildNode: 続く技が必殺技の場合はrush属性を付与しない（必殺技はラッシュ属性を持てない仕様）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    store.addMoveDefinition(characterId, 'special', '昇竜拳');
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, 'キャンセルラッシュ');
    store.addChildNode(characterId, treeId, rushId, '昇竜拳');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '昇竜拳').attributes).toEqual([]);
  });

  it('addChildNode: 続く技がSA(CA含む)の場合もrush属性を付与しない', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    store.addMoveDefinition(characterId, 'superArt', 'SA3');
    store.addMoveDefinition(characterId, 'superArt', 'CA');
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, 'キャンセルラッシュ');
    store.addChildNode(characterId, treeId, rushId, 'SA3');
    store.addChildNode(characterId, treeId, rushId, 'CA');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, 'SA3').attributes).toEqual([]);
    expect(findNodeByMoveName(tree.root, 'CA').attributes).toEqual([]);
  });

  it('renameMoveDefinition: 木に焼き込まれたノード名（強度プレフィックス付き）も新しい技名に置き換わる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const moveId = store.addMoveDefinition(characterId, 'special', '大儀の巨腕');
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    store.addChildNode(characterId, treeId, rootId, '弱大儀の巨腕');

    store.renameMoveDefinition(characterId, moveId, '大義の巨腕');

    const character = getCharacter(characterId);
    expect(character.moveList.find((m) => m.id === moveId)!.name).toBe('大義の巨腕');
    const tree = character.comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '弱大義の巨腕')).toBeTruthy();
  });

  it('renameMoveDefinition: 他の技のrequiredPrecedingMoveNameが旧名を参照していた場合も新名に更新される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const baseMoveId = store.addMoveDefinition(characterId, 'special', '大儀の巨腕');
    const followUpId = store.addMoveDefinition(characterId, 'special', '追撃');
    store.setMoveDefinitionRequiredPrecedingMoveName(characterId, followUpId, '大儀の巨腕');

    store.renameMoveDefinition(characterId, baseMoveId, '大義の巨腕');

    const character = getCharacter(characterId);
    expect(character.moveList.find((m) => m.id === followUpId)!.requiredPrecedingMoveName).toBe(
      '大義の巨腕',
    );
  });

  it('setNodeAttributes: SAノードへ手動でrush属性を設定しようとしても除去される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    store.addMoveDefinition(characterId, 'superArt', 'SA3');
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const moveId = store.addChildNode(characterId, treeId, rootId, 'SA3');

    store.setNodeAttributes(characterId, treeId, moveId, [{ type: 'rush' }]);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, 'SA3').attributes).toEqual([]);
  });

  it('addChildNode: 親がラッシュでなければ、通常技を追加しても自動付与しない（回帰確認）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    store.addChildNode(characterId, treeId, rootId, '中P');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '中P').attributes).toEqual([]);
  });

  it('setNodeAttributes: 必殺技ノードへ手動でrush属性を設定しようとしても除去される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    store.addMoveDefinition(characterId, 'special', '昇竜拳');
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const moveId = store.addChildNode(characterId, treeId, rootId, '昇竜拳');

    store.setNodeAttributes(characterId, treeId, moveId, [{ type: 'rush' }, { type: 'delay' }]);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '昇竜拳').attributes).toEqual([{ type: 'delay' }]);
  });

  it('setNodeAttributes: 通常技ノードへの手動rush設定は引き続き可能（回帰確認）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const moveId = store.addChildNode(characterId, treeId, rootId, '中P');

    store.setNodeAttributes(characterId, treeId, moveId, [{ type: 'rush' }]);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '中P').attributes).toEqual([{ type: 'rush' }]);
  });

  function makeClipboardNode(moveName: string, children: MoveNode[] = []): MoveNode {
    return {
      id: `clip-${moveName}`,
      moveName,
      attributes: [],
      specialNote: '',
      branchStats: null,
      createdBy: 'テスト',
      createdAt: '2026-01-01T00:00:00.000Z',
      children,
    } as unknown as MoveNode;
  }

  it('pasteClipboard: 貼り付け先が「キャンセルラッシュ」なら、貼り付けた断片の先頭ノードに自動でrush属性が付く', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, 'キャンセルラッシュ');

    useAppStore.setState({ clipboard: [makeClipboardNode('中P', [makeClipboardNode('強P')])] });
    store.pasteClipboard(characterId, treeId, rushId);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '中P').attributes).toEqual([{ type: 'rush' }]);
    // 断片内部（孫以下）のノードはコピー内容のまま変更しない
    expect(findNodeByMoveName(tree.root, '強P').attributes).toEqual([]);
  });

  it('pasteClipboard: 貼り付け先が「生ラッシュ」でも同様にrush属性が付く', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, '生ラッシュ');

    useAppStore.setState({ clipboard: [makeClipboardNode('中P')] });
    store.pasteClipboard(characterId, treeId, rushId);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '中P').attributes).toEqual([{ type: 'rush' }]);
  });

  it('pasteClipboard: 貼り付けた断片の先頭が必殺技の場合はrush属性を付与しない', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    store.addMoveDefinition(characterId, 'special', '昇竜拳');
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const rushId = store.addChildNode(characterId, treeId, rootId, 'キャンセルラッシュ');

    useAppStore.setState({ clipboard: [makeClipboardNode('昇竜拳')] });
    store.pasteClipboard(characterId, treeId, rushId);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '昇竜拳').attributes).toEqual([]);
  });

  it('pasteClipboard: 貼り付け先がラッシュでなければ自動付与しない（回帰確認）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '2中K始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;

    useAppStore.setState({ clipboard: [makeClipboardNode('中P')] });
    store.pasteClipboard(characterId, treeId, rootId);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, '中P').attributes).toEqual([]);
  });
});

describe('使い方ガイド（チュートリアル）: 既視フラグとリセット', () => {
  beforeEach(() => {
    useAppStore.setState({
      characters: [...createInitialCharacterRoster(), createTutorialCharacter()],
      isGuest: false,
      hasSeenTutorialIntro: false,
    });
  });

  it('markTutorialIntroSeen: ログイン済みならhasSeenTutorialIntroがtrueになる', () => {
    useAppStore.getState().markTutorialIntroSeen();
    expect(useAppStore.getState().hasSeenTutorialIntro).toBe(true);
  });

  it('markTutorialIntroSeen: ゲストの場合はhasSeenTutorialIntro(store側)を変更しない（sessionStorage側で完結させるため）', () => {
    useAppStore.setState({ isGuest: true });
    useAppStore.getState().markTutorialIntroSeen();
    expect(useAppStore.getState().hasSeenTutorialIntro).toBe(false);
  });

  it('resetTutorial: チュートリアルキャラクターに加えた変更が消え、既定の4本の木に戻り、既視フラグも解除される', () => {
    const store = useAppStore.getState();
    const tutorial = getCharacter(TUTORIAL_CHARACTER_ID);
    const firstTree = tutorial.comboTrees[0];
    store.addChildNode(TUTORIAL_CHARACTER_ID, firstTree.id, firstTree.root.id, 'テスト用ノード');

    expect(
      findNodeByMoveNameOrNull(getCharacter(TUTORIAL_CHARACTER_ID).comboTrees[0].root, 'テスト用ノード'),
    ).not.toBeNull();

    useAppStore.setState({ hasSeenTutorialIntro: true });
    store.resetTutorial();

    const resetTutorial = getCharacter(TUTORIAL_CHARACTER_ID);
    expect(resetTutorial.comboTrees.map((tree) => tree.label)).toEqual([
      '①属性で見た目が変わる',
      '②ダメージは自動計算',
      '③グループ化(始動A)',
      '③グループ化(始動B)',
      '④木の作り方',
    ]);
    expect(findNodeByMoveNameOrNull(resetTutorial.comboTrees[0].root, 'テスト用ノード')).toBeNull();
    expect(useAppStore.getState().hasSeenTutorialIntro).toBe(false);
  });

  it('resetTutorial: ゲストの場合はhasSeenTutorialIntro(store側)を変更しない', () => {
    useAppStore.setState({ isGuest: true, hasSeenTutorialIntro: false });
    useAppStore.getState().resetTutorial();
    expect(useAppStore.getState().hasSeenTutorialIntro).toBe(false);
  });
});

describe('ログイン/ゲスト切り替え時の画面遷移リセット（前回選んでいたキャラクターへ直行してしまう不具合の修正）', () => {
  beforeEach(() => {
    useAppStore.setState({
      selectedCharacterId: 'ryu',
      selectedNodeId: 'some-node',
      moveStatsCharacterId: 'ryu',
    });
  });

  it('goToCharacterSelect: selectedCharacterId/selectedNodeId/moveStatsCharacterIdをすべてnullに戻す', () => {
    useAppStore.getState().goToCharacterSelect();

    const state = useAppStore.getState();
    expect(state.selectedCharacterId).toBeNull();
    expect(state.selectedNodeId).toBeNull();
    expect(state.moveStatsCharacterId).toBeNull();
  });

  it('enterGuestMode: 画面遷移状態をすべてリセットする', () => {
    useAppStore.getState().enterGuestMode();

    const state = useAppStore.getState();
    expect(state.isGuest).toBe(true);
    expect(state.selectedCharacterId).toBeNull();
    expect(state.selectedNodeId).toBeNull();
    expect(state.moveStatsCharacterId).toBeNull();
  });

  it('logout（ゲストの場合）: 画面遷移状態をすべてリセットする', async () => {
    useAppStore.setState({ isGuest: true });
    await useAppStore.getState().logout();

    const state = useAppStore.getState();
    expect(state.isGuest).toBe(false);
    expect(state.selectedCharacterId).toBeNull();
    expect(state.selectedNodeId).toBeNull();
    expect(state.moveStatsCharacterId).toBeNull();
  });
});

describe('setNodeUsesOD', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('指定ノードだけusesODが切り替わり、他のノードには影響しない', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '小P始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const childId = store.addChildNode(characterId, treeId, rootId, '中P');

    store.setNodeUsesOD(characterId, treeId, childId, true);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.usesOD).toBeUndefined();
    expect(findNodeByMoveName(tree.root, '中P').usesOD).toBe(true);

    store.setNodeUsesOD(characterId, treeId, childId, false);
    const treeAfterUncheck = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(treeAfterUncheck.root, '中P').usesOD).toBeUndefined();
  });
});

describe('setNodeRecordsBranchStats', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('葉ノードでない指定ノードだけrecordsBranchStatsが切り替わり、他のノードには影響しない', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '小P始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;
    const childId = store.addChildNode(characterId, treeId, rootId, '中P');
    store.addChildNode(characterId, treeId, childId, '強P'); // 中Pを葉ノードでなくする

    store.setNodeRecordsBranchStats(characterId, treeId, childId, true);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.recordsBranchStats).toBeUndefined();
    expect(findNodeByMoveName(tree.root, '中P').recordsBranchStats).toBe(true);

    store.setNodeRecordsBranchStats(characterId, treeId, childId, false);
    const treeAfterUncheck = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(treeAfterUncheck.root, '中P').recordsBranchStats).toBeUndefined();
  });
});

describe('createComboTree', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('attributesを省略すると始動技(root)の属性は空のまま(既定の挙動)', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createComboTree(characterId, '2中K始動');
    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.attributes).toEqual([]);
  });

  it('attributesを渡すと始動技(root)自身にその属性が付く(「〜のパニカン始動」コンボを表現するため)', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '2中K始動', [{ type: 'punishCounter' }]);
    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.attributes).toEqual([{ type: 'punishCounter' }]);
  });

  it('starterMoveOptionsを渡すと「汎用コンボ」として、rootにstartingMoveOptionsが付く', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '中攻撃', [], undefined, [['弱P'], ['弱K']]);
    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.startingMoveOptions).toEqual([['弱P'], ['弱K']]);
  });

  it('starterMoveOptionsの候補は2技以上の並び(ジャンプ攻撃始動など)も登録できる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '中攻撃', [], undefined, [['弱P'], ['J強K', '強P']]);
    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.startingMoveOptions).toEqual([['弱P'], ['J強K', '強P']]);
  });

  it('starterMoveOptionsを省略すると通常の木のまま(startingMoveOptionsは付かない)', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createComboTree(characterId, '2中K始動');
    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.startingMoveOptions).toBeUndefined();
  });
});

describe('renameComboTree / setComboTreeStarterMoveOptions', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('renameComboTree: 通常の木はlabelだけが変わり、root.moveNameは変わらない(実技の参照名を壊さないため)', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createComboTree(characterId, '2中K始動');

    useAppStore.getState().renameComboTree(characterId, treeId, '2中K始動(改)');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.label).toBe('2中K始動(改)');
    expect(tree.root.moveName).toBe('2中K始動'); // 実技名としてはそのまま
  });

  it('createComboTree: 汎用コンボのrootは、ラベルに関わらず常にプレースホルダ名になる(特定の技名を名乗るのは不自然というユーザー指摘)', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '中攻撃', [], undefined, [['弱P'], ['弱K']]);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.label).toBe('中攻撃');
    expect(tree.root.moveName).toBe('（始動技）');
  });

  it('renameComboTree: 汎用コンボはlabelだけが変わり、root.moveNameはプレースホルダのまま変わらない', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '中攻撃', [], undefined, [['弱P'], ['弱K']]);

    useAppStore.getState().renameComboTree(characterId, treeId, '中段攻撃');

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.label).toBe('中段攻撃');
    expect(tree.root.moveName).toBe('（始動技）');
  });

  it('setComboTreeStarterMoveOptions: 汎用コンボの候補一覧を後から差し替えられる（複数技の並びも含めて）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '中攻撃', [], undefined, [['弱P'], ['弱K']]);

    useAppStore
      .getState()
      .setComboTreeStarterMoveOptions(characterId, treeId, [['弱P'], ['弱K'], ['J強K', '強P']]);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.startingMoveOptions).toEqual([['弱P'], ['弱K'], ['J強K', '強P']]);
    expect(tree.root.moveName).toBe('（始動技）'); // 候補が残っている間はプレースホルダのまま
  });

  it('setComboTreeStarterMoveOptions: 空配列を渡すとstartingMoveOptions自体が消え、rootの表示名はラベルへ差し替わる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore
      .getState()
      .createComboTree(characterId, '中攻撃', [], undefined, [['弱P'], ['弱K']]);

    useAppStore.getState().setComboTreeStarterMoveOptions(characterId, treeId, []);

    const tree = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!;
    expect(tree.root.startingMoveOptions).toBeUndefined();
    // プレースホルダ「（始動技）」のまま実技を持たない状態で残らないよう、ラベルを引き継ぐ
    expect(tree.root.moveName).toBe('中攻撃');
  });
});

describe('共通区間を名前付きグループとして折りたたむ機能', () => {
  beforeEach(() => {
    useAppStore.setState({
      characters: createInitialCharacterRoster(),
      groupModeActive: false,
      groupModeAnchorId: null,
      groupSelectedIds: [],
      groupModeRuns: [],
      expandedGroupIds: [],
      selectedNodeId: null,
    });
  });

  function buildChainTree(characterId: string) {
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '小P始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;

    const aId = store.addChildNode(characterId, treeId, rootId, 'a');
    const bId = store.addChildNode(characterId, treeId, aId, 'b');
    const cId = store.addChildNode(characterId, treeId, bId, 'c');
    const dId = store.addChildNode(characterId, treeId, cId, 'd');

    return { treeId, rootId, aId, bId, cId, dId };
  }

  it('起点から続く区間に名前を付けると、対象ノードすべてに同じgroupIdが付き、カタログに追加される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const { aId, bId, cId } = buildChainTree(characterId);

    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const character = getCharacter(characterId);
    const tree = character.comboTrees[0];
    const a = findNodeByMoveName(tree.root, 'a');
    const b = findNodeByMoveName(tree.root, 'b');
    const c = findNodeByMoveName(tree.root, 'c');
    const d = findNodeByMoveName(tree.root, 'd');

    expect(a.id).toBe(aId);
    expect(a.groupId).toBeDefined();
    expect(a.groupId).toBe(b.groupId);
    expect(a.groupId).toBe(c.groupId);
    expect(d.groupId).toBeUndefined(); // 選択範囲外は影響を受けない

    expect(character.namedComboGroups).toHaveLength(1);
    expect(character.namedComboGroups[0].name).toBe('コンボA');

    // グループ化モードは確定後に終了する
    expect(useAppStore.getState().groupModeAnchorId).toBeNull();
    expect(useAppStore.getState().groupSelectedIds).toEqual([]);
  });

  it('別の木で同名グループを付けると、同じgroupId（同じカタログ項目）が再利用される', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const first = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(first.aId);
    useAppStore.getState().setGroupSelectedIds([first.bId, first.cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const second = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(second.aId);
    useAppStore.getState().setGroupSelectedIds([second.bId, second.cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const character = getCharacter(characterId);
    expect(character.namedComboGroups).toHaveLength(1); // カタログは増えない

    const firstA = findNodeByMoveName(character.comboTrees[0].root, 'a');
    const secondA = findNodeByMoveName(character.comboTrees[1].root, 'a');
    expect(firstA.groupId).toBe(secondA.groupId);
  });

  it('renameComboGroup: groupIdは変えずに名前だけ変更する。全出現箇所は同じgroupIdのまま影響を受ける', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const first = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(first.aId);
    useAppStore.getState().setGroupSelectedIds([first.bId, first.cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const second = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(second.aId);
    useAppStore.getState().setGroupSelectedIds([second.bId, second.cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const groupId = getCharacter(characterId).namedComboGroups[0].id;
    useAppStore.getState().renameComboGroup(characterId, groupId, '改名後');

    const character = getCharacter(characterId);
    expect(character.namedComboGroups).toHaveLength(1);
    expect(character.namedComboGroups[0].id).toBe(groupId);
    expect(character.namedComboGroups[0].name).toBe('改名後');

    // 実データ側のgroupIdは変わらないため、両方の出現箇所とも引き続き同じグループとして扱われる
    const firstA = findNodeByMoveName(character.comboTrees[0].root, 'a');
    const secondA = findNodeByMoveName(character.comboTrees[1].root, 'a');
    expect(firstA.groupId).toBe(groupId);
    expect(secondA.groupId).toBe(groupId);
  });

  it('renameComboGroup: 空文字（トリム後）を渡した場合は変更しない', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const { aId, bId, cId } = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const groupId = getCharacter(characterId).namedComboGroups[0].id;
    useAppStore.getState().renameComboGroup(characterId, groupId, '   ');

    expect(getCharacter(characterId).namedComboGroups[0].name).toBe('コンボA');
  });

  it('buildGroupViewで表示すると、対象区間が1個のピルにまとまり、末尾ノードの先の子はそのまま繋がる', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const { treeId, aId, bId, cId, dId } = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const character = getCharacter(characterId);
    const tree = character.comboTrees.find((t) => t.id === treeId)!;
    const groupNameById = new Map(character.namedComboGroups.map((g) => [g.id, g.name]));

    const { viewRoot, pillMetaById } = buildGroupView(tree.root, groupNameById, new Set());

    // root -> pill(a) -> d
    const pillNode = viewRoot.children[0];
    expect(pillNode.id).toBe(aId);
    expect(pillNode.children.map((c) => c.id)).toEqual([dId]);

    const meta = pillMetaById.get(aId);
    expect(meta?.groupName).toBe('コンボA');
    expect(meta?.memberIds).toEqual([aId, bId, cId]);
  });

  it('ungroupNodeで区間全体のgroupIdが解除される（カタログ自体は残る）', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const { treeId, aId, bId, cId } = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    // 区間の途中(b)から解除しても、区間全体(a,b,c)が解除される
    useAppStore.getState().ungroupNode(characterId, treeId, bId);

    const character = getCharacter(characterId);
    const tree = character.comboTrees.find((t) => t.id === treeId)!;
    expect(findNodeByMoveName(tree.root, 'a').groupId).toBeUndefined();
    expect(findNodeByMoveName(tree.root, 'b').groupId).toBeUndefined();
    expect(findNodeByMoveName(tree.root, 'c').groupId).toBeUndefined();
    expect(character.namedComboGroups).toHaveLength(1); // カタログ自体は残る
  });

  it('detachNodeFromGroupで指定ノード(+同groupIdの子孫)だけがグループから外れ、祖先や別の枝は影響を受けない', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const { treeId, aId, bId, cId } = buildChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    // addChildNodeは親のgroupIdを自動継承するため、cの下に新しく足した枝は
    // どちらも「コンボA」グループの一部として作られる
    useAppStore.getState().addChildNode(characterId, treeId, cId, 'e');
    const fId = useAppStore.getState().addChildNode(characterId, treeId, cId, 'f');

    // fだけを切り離す（例: 本来グループに含めたくなかった枝）
    useAppStore.getState().detachNodeFromGroup(characterId, treeId, fId);

    const character = getCharacter(characterId);
    const tree = character.comboTrees.find((t) => t.id === treeId)!;
    const groupId = character.namedComboGroups[0].id;

    expect(findNodeByMoveName(tree.root, 'f').groupId).toBeUndefined();
    // 祖先(a,b,c)と、切り離していないもう一方の枝(e)はグループのまま
    expect(findNodeByMoveName(tree.root, 'a').groupId).toBe(groupId);
    expect(findNodeByMoveName(tree.root, 'b').groupId).toBe(groupId);
    expect(findNodeByMoveName(tree.root, 'c').groupId).toBe(groupId);
    expect(findNodeByMoveName(tree.root, 'e').groupId).toBe(groupId);
    expect(character.namedComboGroups).toHaveLength(1); // カタログ自体は残る
  });

  it('複数の枝をまとめて同じグループとして登録できる（addGroupModeRun/setGroupModeAnchor）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '小P始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;

    // root -> branch -> [eA -> eB, fA -> fB]（branchで2本に分岐）
    const branchId = store.addChildNode(characterId, treeId, rootId, 'branch');
    const eAId = store.addChildNode(characterId, treeId, branchId, 'eA');
    const eBId = store.addChildNode(characterId, treeId, eAId, 'eB');
    const fAId = store.addChildNode(characterId, treeId, branchId, 'fA');
    const fBId = store.addChildNode(characterId, treeId, fAId, 'fB');

    useAppStore.getState().startGroupMode(eAId);
    useAppStore.getState().setGroupSelectedIds([eBId]);
    useAppStore.getState().addGroupModeRun();

    // 1本目を追加した直後は、起点待ち（groupModeAnchorId=null）だがモード自体は継続している
    expect(useAppStore.getState().groupModeRuns).toEqual([{ anchorId: eAId, selectedIds: [eBId] }]);
    expect(useAppStore.getState().groupModeAnchorId).toBeNull();
    expect(useAppStore.getState().groupModeActive).toBe(true);

    useAppStore.getState().setGroupModeAnchor(fAId);
    useAppStore.getState().setGroupSelectedIds([fBId]);
    useAppStore.getState().confirmGroupSelection(characterId, 'コンボA');

    const character = getCharacter(characterId);
    const tree = character.comboTrees.find((t) => t.id === treeId)!;
    const eA = findNodeByMoveName(tree.root, 'eA');
    const eB = findNodeByMoveName(tree.root, 'eB');
    const fA = findNodeByMoveName(tree.root, 'fA');
    const fB = findNodeByMoveName(tree.root, 'fB');

    expect(eA.groupId).toBeDefined();
    expect(eA.groupId).toBe(eB.groupId);
    expect(eA.groupId).toBe(fA.groupId);
    expect(eA.groupId).toBe(fB.groupId);
    expect(character.namedComboGroups).toHaveLength(1);

    // 確定後はモード自体も完全に終了する
    expect(useAppStore.getState().groupModeActive).toBe(false);
    expect(useAppStore.getState().groupModeRuns).toEqual([]);

    // 表示側（groupView.ts）は無改造でも、枝ごとに独立したピルとして畳まれる
    const groupNameById = new Map(character.namedComboGroups.map((g) => [g.id, g.name]));
    const { pillMetaById } = buildGroupView(tree.root, groupNameById, new Set());
    expect(pillMetaById.get(eAId)?.memberIds).toEqual([eAId, eBId]);
    expect(pillMetaById.get(fAId)?.memberIds).toEqual([fAId, fBId]);
  });

  it('removeGroupModeRunで登録済みの枝を取り消せる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const { aId, bId, cId } = buildChainTree(characterId);

    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId]);
    useAppStore.getState().addGroupModeRun();
    useAppStore.getState().setGroupModeAnchor(cId);
    useAppStore.getState().addGroupModeRun();

    expect(useAppStore.getState().groupModeRuns).toHaveLength(2);

    useAppStore.getState().removeGroupModeRun(0);

    expect(useAppStore.getState().groupModeRuns).toEqual([{ anchorId: cId, selectedIds: [] }]);
  });
});

describe('一致箇所への一括反映機能', () => {
  beforeEach(() => {
    useAppStore.setState({
      characters: createInitialCharacterRoster(),
      matchModeAnchorId: null,
      matchSelectedIds: [],
      matchedAnchorIds: null,
      matchChainLength: 0,
      matchEditBeforeSnapshot: null,
      selectedNodeId: null,
      replaceModeAnchorId: null,
      replaceSelectedIds: [],
      replacementChainIds: null,
    });
  });

  function buildNamedChainTree(characterId: string, names: string[]) {
    const store = useAppStore.getState();
    const treeId = store.createComboTree(characterId, '小P始動');
    const rootId = getCharacter(characterId).comboTrees.find((t) => t.id === treeId)!.root.id;

    let parentId = rootId;
    const ids: string[] = [];
    for (const name of names) {
      const id = store.addChildNode(characterId, treeId, parentId, name);
      ids.push(id);
      parentId = id;
    }
    return { treeId, rootId, ids };
  }

  it('技名が完全一致する一本道をすべて見つけ、途中が違う箇所は除外する', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const first = buildNamedChainTree(characterId, ['p', 'q', 'r']);
    const second = buildNamedChainTree(characterId, ['p', 'q', 'r']);
    buildNamedChainTree(characterId, ['p', 'x', 'r']); // 途中が違うので一致しない

    useAppStore.getState().startMatchMode(first.ids[0]);
    useAppStore.getState().setMatchSelectedIds([first.ids[1], first.ids[2]]);
    useAppStore.getState().confirmMatchSearch(characterId, false);

    const matched = useAppStore.getState().matchedAnchorIds;
    expect([...(matched ?? [])].sort()).toEqual([first.ids[0], second.ids[0]].sort());
    expect(useAppStore.getState().matchChainLength).toBe(3);
    expect(useAppStore.getState().matchModeAnchorId).toBeNull(); // 選択モードは検索確定で終了
  });

  it('境界内の内容変更と末尾への追加が他の一致箇所へ反映される（branchStatsは対象外・境界より先は保持）', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const source = buildNamedChainTree(characterId, ['p', 'q', 'r']);
    const target = buildNamedChainTree(characterId, ['p', 'q', 'r']);

    const store = useAppStore.getState();
    // targetのr(末尾)に元々あった独自の続き。境界より先なので壊れないことを確認する対象
    const preExistingId = store.addChildNode(characterId, target.treeId, target.ids[2], '既存の続き');
    // targetのq(位置1)にbranchStatsを設定しておく。上書きされないことを確認する対象
    store.setNodeBranchStats(characterId, target.treeId, target.ids[1], {
      damage: 1234,
      dGaugeChange: null,
      opponentDGaugeChip: null,
      saGaugeGain: null,
      isDamageAutoSynced: false,
      isOpponentDGaugeChipAutoSynced: true,
      isDGaugeChangeAutoSynced: true,
      isSaGaugeGainAutoSynced: true,
      damageRating: null,
      dGaugeRating: null,
      saGaugeRating: null,
      carryRating: null,
      okizemeRating: null,
      isOkizemeFromLibrary: false,
      linkedOkizemeNodeRef: null,
      difficultyRating: null,
      overallRating: null,
      isOverallRatingAutoSynced: true,
      plusFrame: null,
      okizemeUnavailable: false,
      isFavorite: false,
      startHitCondition: null,
      isJustParryStart: false,
      isRushStart: false,
      usesCA: false,
      finishingSpecialVariant: null,
      resolvedSuperArtName: null,
      finishingMoveOptions: [],
      startingMoveNames: null,
      startingMoveCancelHitIndex: null,
    });

    useAppStore.getState().startMatchMode(source.ids[0]);
    useAppStore.getState().setMatchSelectedIds([source.ids[1], source.ids[2]]);
    useAppStore.getState().confirmMatchSearch(characterId, false);

    useAppStore.getState().startEditingMatch(source.ids[0]);

    // 境界内(位置1)の内容を変更
    useAppStore.getState().updateNodeMoveName(characterId, source.treeId, source.ids[1], 'q改');
    // 末尾(位置2)に新しいノードを追加
    const newTailId = useAppStore.getState().addChildNode(characterId, source.treeId, source.ids[2], '新しい枝');

    useAppStore.getState().propagateMatchChanges(characterId);

    const character = getCharacter(characterId);
    const targetTree = character.comboTrees.find((t) => t.id === target.treeId)!;

    const targetQ = findNodeByMoveName(targetTree.root, 'q改');
    expect(targetQ.id).toBe(target.ids[1]); // 実体は上書きするだけで、IDは変わらない
    expect(targetQ.branchStats?.damage).toBe(1234); // branchStatsは対象外で保持される

    const targetR = findNodeByMoveName(targetTree.root, 'r');
    const targetNewTail = targetR.children.find((c) => c.moveName === '新しい枝');
    expect(targetNewTail).toBeDefined();
    expect(targetNewTail!.id).not.toBe(newTailId); // クローンなのでIDは新規
    expect(targetNewTail!.branchStats).toBeNull();

    // 境界より先に元々あった独自の続きは壊れていない
    const preExisting = targetR.children.find((c) => c.id === preExistingId);
    expect(preExisting?.moveName).toBe('既存の続き');

    // 反映後はモードごと完全に終了する
    expect(useAppStore.getState().matchedAnchorIds).toBeNull();
    expect(useAppStore.getState().matchEditBeforeSnapshot).toBeNull();
  });

  it('一致箇所を丸ごと別の内容に置換しても、各箇所が個別に持つ続きは保持される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const source = buildNamedChainTree(characterId, ['p', 'q', 'r']);
    const target = buildNamedChainTree(characterId, ['p', 'q', 'r']);
    const replaceSource = buildNamedChainTree(characterId, ['x', 'y']);

    const store = useAppStore.getState();
    // targetのr(末尾)に元々あった独自の続き。置換後も繋ぎ直されることを確認する対象
    const preExistingId = store.addChildNode(characterId, target.treeId, target.ids[2], '既存の続き');

    useAppStore.getState().startMatchMode(source.ids[0]);
    useAppStore.getState().setMatchSelectedIds([source.ids[1], source.ids[2]]);
    useAppStore.getState().confirmMatchSearch(characterId, false);
    expect(useAppStore.getState().matchChainLength).toBe(3);

    useAppStore.getState().startReplaceSelection(replaceSource.ids[0]);
    useAppStore.getState().setReplaceSelectedIds([replaceSource.ids[1]]);
    useAppStore.getState().confirmReplaceSelection();
    expect(useAppStore.getState().replacementChainIds).toEqual([replaceSource.ids[0], replaceSource.ids[1]]);

    useAppStore.getState().propagateReplaceChanges(characterId);

    const character = getCharacter(characterId);

    const sourceTree = character.comboTrees.find((t) => t.id === source.treeId)!;
    const sourceX = findNodeByMoveName(sourceTree.root, 'x');
    expect(sourceX.id).not.toBe(source.ids[0]); // 丸ごと差し替えなので新しいID
    expect(sourceX.children).toHaveLength(1);
    expect(sourceX.children[0].moveName).toBe('y');
    expect(sourceX.children[0].children).toHaveLength(0); // 元々続きが無かった箇所は空のまま
    expect(findNodeInComboTrees(character.comboTrees, source.ids[1])).toBeNull(); // 旧'q'は消える
    expect(findNodeInComboTrees(character.comboTrees, source.ids[2])).toBeNull(); // 旧'r'は消える

    const targetTree = character.comboTrees.find((t) => t.id === target.treeId)!;
    const targetX = findNodeByMoveName(targetTree.root, 'x');
    const targetY = targetX.children[0];
    expect(targetY.moveName).toBe('y');
    const preserved = targetY.children.find((c) => c.id === preExistingId);
    expect(preserved?.moveName).toBe('既存の続き'); // 個別の続きはそのまま繋ぎ直される

    // 置換内容のコピー元(replaceSource自身)は一致箇所ではないため変更されない
    const replaceSourceTree = character.comboTrees.find((t) => t.id === replaceSource.treeId)!;
    expect(findNodeByMoveName(replaceSourceTree.root, 'x').id).toBe(replaceSource.ids[0]);

    // 反映後はモードごと完全に終了する
    expect(useAppStore.getState().matchedAnchorIds).toBeNull();
    expect(useAppStore.getState().replacementChainIds).toBeNull();
  });

  it('置換元として使ったノード自身が一致箇所に含まれる場合はスキップされる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const source = buildNamedChainTree(characterId, ['p', 'q', 'r']);
    const target = buildNamedChainTree(characterId, ['p', 'q', 'r']);

    useAppStore.getState().startMatchMode(source.ids[0]);
    useAppStore.getState().setMatchSelectedIds([source.ids[1], source.ids[2]]);
    useAppStore.getState().confirmMatchSearch(characterId, false);

    // 一致箇所(source)自身を編集してから、置換内容として選ぶ
    useAppStore.getState().updateNodeMoveName(characterId, source.treeId, source.ids[0], 'p改');
    useAppStore.getState().startReplaceSelection(source.ids[0]);
    useAppStore.getState().setReplaceSelectedIds([source.ids[1]]);
    useAppStore.getState().confirmReplaceSelection();
    useAppStore.getState().propagateReplaceChanges(characterId);

    const character = getCharacter(characterId);
    const sourceTree = character.comboTrees.find((t) => t.id === source.treeId)!;
    // 置換元自身はスキップされ、編集した内容のまま(idも変わらない)
    expect(findNodeByMoveName(sourceTree.root, 'p改').id).toBe(source.ids[0]);

    const targetTree = character.comboTrees.find((t) => t.id === target.treeId)!;
    expect(findNodeByMoveName(targetTree.root, 'p改').id).not.toBe(target.ids[0]);
  });
});

describe('技データベース（moveStatsDatabase）', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster(), moveStatsDatabase: {} });
  });

  it('setMoveStatsは指定キャラ・指定技だけを更新し、他キャラのデータには影響しない', () => {
    const [charA, charB] = useAppStore.getState().characters;

    useAppStore.getState().setMoveStats(charA.id, '弱P', {
      isMultiHit: false,
      hits: [
        {
          damage: 300,
          modifier: '',
          dGaugeGain: 10,
          saGaugeGain: 5,
          dGaugeChip: 20,
          dGaugeChipPunishCounter: -50,
          minDamageGuaranteePercent: null,
          dGaugeGainDuringRush: null,
          cancelType: null,
          cancelableSuperArts: [],
        },
      ],
      cancelableSuperArtNames: [],
      sharesModifierAcrossHits: false,
    });

    expect(useAppStore.getState().moveStatsDatabase[charA.id]['弱P'].hits[0].damage).toBe(300);
    expect(useAppStore.getState().moveStatsDatabase[charB.id]).toBeUndefined();
  });

  it('複数ヒット技はhitsに段数ぶんの数値を持ち、区間合計が手計算通りになる', () => {
    const [char] = useAppStore.getState().characters;

    // 三段技で200/200/400ダメージの例
    useAppStore.getState().setMoveStats(char.id, '中K', {
      isMultiHit: true,
      hits: [
        { damage: 200, modifier: '', dGaugeGain: null, saGaugeGain: null, dGaugeChip: null, dGaugeChipPunishCounter: null, minDamageGuaranteePercent: null, dGaugeGainDuringRush: null, cancelType: null, cancelableSuperArts: [] },
        { damage: 200, modifier: '', dGaugeGain: null, saGaugeGain: null, dGaugeChip: null, dGaugeChipPunishCounter: null, minDamageGuaranteePercent: null, dGaugeGainDuringRush: null, cancelType: null, cancelableSuperArts: [] },
        { damage: 400, modifier: '', dGaugeGain: null, saGaugeGain: null, dGaugeChip: null, dGaugeChipPunishCounter: null, minDamageGuaranteePercent: null, dGaugeGainDuringRush: null, cancelType: null, cancelableSuperArts: [] },
      ],
      cancelableSuperArtNames: [],
      sharesModifierAcrossHits: false,
    });

    const stats = useAppStore.getState().moveStatsDatabase[char.id]['中K'];
    const allHitsTotal = stats.hits.reduce((sum, hit) => sum + (hit.damage ?? 0), 0);
    const lastTwoHitsTotal = stats.hits.slice(1, 3).reduce((sum, hit) => sum + (hit.damage ?? 0), 0);

    expect(allHitsTotal).toBe(800);
    expect(lastTwoHitsTotal).toBe(600);
  });

  it('restoreMoveStatsDatabaseは壊れた値をnullに落とし、hitsが空なら1要素で補う', () => {
    const [char] = useAppStore.getState().characters;

    useAppStore.getState().restoreMoveStatsDatabase({
      [char.id]: {
        '強P': {
          isMultiHit: false,
          hits: [{ damage: 'oops', modifier: '始動補正20%', dGaugeGain: 5, saGaugeGain: null, dGaugeChip: undefined }],
        },
        '2強K': { isMultiHit: true, hits: [] },
      },
      '存在しないキャラ扱いでもそのまま保持': { x: { isMultiHit: false, hits: [{ damage: 1, dGaugeGain: null, saGaugeGain: null, dGaugeChip: null }] } },
    });

    const db = useAppStore.getState().moveStatsDatabase;
    expect(db[char.id]['強P']).toEqual({
      isMultiHit: false,
      hits: [
        {
          damage: null,
          modifier: '始動補正20%',
          dGaugeGain: 5,
          saGaugeGain: null,
          dGaugeChip: null,
          dGaugeChipPunishCounter: null,
          minDamageGuaranteePercent: null,
          dGaugeGainDuringRush: null,
          cancelType: null,
          cancelableSuperArts: [],
        },
      ],
      cancelableSuperArtNames: [],
      sharesModifierAcrossHits: false,
    });
    // hitsが空配列で保存されていても、読み込み後は最低1要素に補完される
    expect(db[char.id]['2強K'].hits).toHaveLength(1);
  });

  it('restoreMoveStatsDatabaseはcancelableSuperArtNamesを保持しつつ、文字列以外の要素は取り除く', () => {
    const [char] = useAppStore.getState().characters;

    useAppStore.getState().restoreMoveStatsDatabase({
      [char.id]: {
        '強P': {
          isMultiHit: false,
          hits: [],
          cancelableSuperArtNames: ['SA3', 42, null, 'SA1'],
        },
      },
    });

    expect(useAppStore.getState().moveStatsDatabase[char.id]['強P'].cancelableSuperArtNames).toEqual([
      'SA3',
      'SA1',
    ]);
  });

  it('壊れたJSON（配列やnull）を読み込んでも空のデータベースにフォールバックする', () => {
    useAppStore.getState().setMoveStats(useAppStore.getState().characters[0].id, '弱P', {
      isMultiHit: false,
      hits: [
        {
          damage: 999,
          modifier: '',
          dGaugeGain: null,
          saGaugeGain: null,
          dGaugeChip: null,
          dGaugeChipPunishCounter: null,
          minDamageGuaranteePercent: null,
          dGaugeGainDuringRush: null,
          cancelType: null,
          cancelableSuperArts: [],
        },
      ],
      cancelableSuperArtNames: [],
      sharesModifierAcrossHits: false,
    });

    useAppStore.getState().restoreMoveStatsDatabase(null);

    expect(useAppStore.getState().moveStatsDatabase).toEqual({});
  });
});

describe('moveNode（兄弟内での入れ替え。SideDrawerPanelの「上/下の枝と入れ替え」ボタンが使う index 計算の検証）', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  function makeChild(id: string, moveName: string): MoveNode {
    return {
      id,
      moveName,
      attributes: [],
      specialNote: '',
      branchStats: null,
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
    };
  }

  it('上の枝と入れ替え（toIndex = 現在位置 - 1）で隣の兄弟と位置が入れ替わる', () => {
    const target = useAppStore.getState().characters[0];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        moveList: [],
        comboTrees: [
          {
            id: 't1',
            label: '始動',
            root: {
              ...makeChild('root', '始動'),
              children: [makeChild('a', 'A'), makeChild('b', 'B'), makeChild('c', 'C')],
            },
          },
        ],
      },
    ]);

    // Bを1つ上に移動 → [B, A, C]になるはず
    useAppStore.getState().moveNode(target.id, 't1', 'b', 'root', 0);

    const root = getCharacter(target.id).comboTrees[0].root;
    expect(root.children.map((c) => c.id)).toEqual(['b', 'a', 'c']);
  });

  it('下の枝と入れ替え（toIndex = 現在位置 + 2）で隣の兄弟と位置が入れ替わる', () => {
    const target = useAppStore.getState().characters[0];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        moveList: [],
        comboTrees: [
          {
            id: 't1',
            label: '始動',
            root: {
              ...makeChild('root', '始動'),
              children: [makeChild('a', 'A'), makeChild('b', 'B'), makeChild('c', 'C')],
            },
          },
        ],
      },
    ]);

    // Bを1つ下に移動 → [A, C, B]になるはず
    useAppStore.getState().moveNode(target.id, 't1', 'b', 'root', 3);

    const root = getCharacter(target.id).comboTrees[0].root;
    expect(root.children.map((c) => c.id)).toEqual(['a', 'c', 'b']);
  });

  it('先頭(index 0)を上に、末尾を下に動かそうとしても不正なindexは呼ばれない前提（UI側のdisabled）だが、念のため境界の入れ替えも正しく動く', () => {
    const target = useAppStore.getState().characters[0];

    useAppStore.getState().restoreCharacters([
      {
        id: target.id,
        moveList: [],
        comboTrees: [
          {
            id: 't1',
            label: '始動',
            root: {
              ...makeChild('root', '始動'),
              children: [makeChild('a', 'A'), makeChild('b', 'B')],
            },
          },
        ],
      },
    ]);

    // Aを1つ下に移動 → [B, A]になるはず（index 0 → toIndex 2）
    useAppStore.getState().moveNode(target.id, 't1', 'a', 'root', 2);

    const root = getCharacter(target.id).comboTrees[0].root;
    expect(root.children.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('置き攻め木（okizemeTrees）CRUD', () => {
  beforeEach(() => {
    useAppStore.setState({ characters: createInitialCharacterRoster() });
  });

  it('createOkizemeTreeで木が作られ、ルートノードはlabel・既定のstatsを持つ', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createOkizemeTree(characterId, '後ろ投げ');

    const tree = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!;
    expect(tree.label).toBe('後ろ投げ');
    expect(tree.root.label).toBe('後ろ投げ');
    expect(tree.root.stats).toEqual({ position: null, frameRatings: [] });
    expect(tree.root.children).toEqual([]);
  });

  it('空白だけのラベルは「無題の木」にフォールバックする', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createOkizemeTree(characterId, '   ');
    const tree = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!;
    expect(tree.label).toBe('無題の木');
  });

  it('addOkizemeChildNodeで子ノードが追加され、deleteOkizemeNodeで子孫ごと削除される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createOkizemeTree(characterId, '後ろ投げ');
    const rootId = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root.id;

    const childId = useAppStore.getState().addOkizemeChildNode(characterId, treeId, rootId, '投げ');
    const grandchildId = useAppStore
      .getState()
      .addOkizemeChildNode(characterId, treeId, childId, '中足払い重ね');

    let root = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root;
    expect(root.children).toHaveLength(1);
    expect(root.children[0].id).toBe(childId);
    expect(root.children[0].children[0].id).toBe(grandchildId);

    useAppStore.getState().deleteOkizemeNode(characterId, treeId, childId);
    root = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root;
    expect(root.children).toEqual([]); // 子孫(grandchild)も一緒に消える
  });

  it('updateOkizemeNodeStatsでフレーム帯ごとの評価・位置をまとめて更新できる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createOkizemeTree(characterId, '後ろ投げ');
    const rootId = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root.id;

    useAppStore.getState().updateOkizemeNodeStats(characterId, treeId, rootId, {
      position: 'corner',
      frameRatings: [
        { minFrame: 12, maxFrame: 12, rating: 5 },
        { minFrame: 7, maxFrame: 9, rating: 3 },
      ],
    });

    const root = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root;
    expect(root.stats).toEqual({
      position: 'corner',
      frameRatings: [
        { minFrame: 12, maxFrame: 12, rating: 5 },
        { minFrame: 7, maxFrame: 9, rating: 3 },
      ],
    });
  });

  it('updateOkizemeNodeLabel/updateOkizemeNodeSpecialNoteでラベル・メモを更新できる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createOkizemeTree(characterId, '後ろ投げ');
    const rootId = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root.id;

    useAppStore.getState().updateOkizemeNodeLabel(characterId, treeId, rootId, '前投げ');
    useAppStore.getState().updateOkizemeNodeSpecialNote(characterId, treeId, rootId, '画面端限定');

    const root = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root;
    expect(root.label).toBe('前投げ');
    expect(root.specialNote).toBe('画面端限定');
  });

  it('moveOkizemeTreeで木の並び順を入れ替えられる', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeAId = useAppStore.getState().createOkizemeTree(characterId, '木A');
    const treeBId = useAppStore.getState().createOkizemeTree(characterId, '木B');

    useAppStore.getState().moveOkizemeTree(characterId, treeBId, 'up');

    const trees = getCharacter(characterId).okizemeTrees;
    expect(trees.map((t) => t.id)).toEqual([treeBId, treeAId]);
  });

  it('deleteOkizemeTreeで木が削除され、選択中ノードがその木に属していれば選択解除される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const treeId = useAppStore.getState().createOkizemeTree(characterId, '後ろ投げ');
    const rootId = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root.id;

    useAppStore.getState().selectNode(rootId);
    useAppStore.getState().deleteOkizemeTree(characterId, treeId);

    expect(getCharacter(characterId).okizemeTrees).toEqual([]);
    expect(useAppStore.getState().selectedNodeId).toBeNull();
  });

  it('migrateLegacyCharacter: okizemeTreesが無い旧データでも空配列に補われる（クラッシュしない）', () => {
    const legacy = {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      comboTrees: [],
      namedComboGroups: [],
      // okizemeTrees自体が欠けている旧データを模す
    } as unknown as Parameters<typeof migrateLegacyCharacter>[0];

    const migrated = migrateLegacyCharacter(legacy);
    expect(migrated.okizemeTrees).toEqual([]);
  });

  it('migrateLegacyCharacter: OkizemeStats旧形式（requiredPlusFrame単一値+evaluationRating）は、1件の帯（min=max=その値）へ移行する（2026-10-13の範囲対応）', () => {
    const legacyRoot = {
      id: 'root',
      label: '後ろ投げ',
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      stats: { requiredPlusFrame: 5, position: 'corner', evaluationRating: 4 }, // 旧形式
    } as unknown as OkizemeNode;
    const character = {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      namedComboGroups: [],
      comboTrees: [],
      okizemeTrees: [{ id: 't1', label: '後ろ投げ', root: legacyRoot }],
    } as unknown as Character;

    const migrated = migrateLegacyCharacter(character);

    expect(migrated.okizemeTrees[0].root.stats).toEqual({
      position: 'corner',
      frameRatings: [{ minFrame: 5, maxFrame: 5, rating: 4 }],
    });
  });

  it('migrateLegacyCharacter: OkizemeStats旧形式でrequiredPlusFrameが未入力(null)ならframeRatings: []になる', () => {
    const legacyRoot = {
      id: 'root',
      label: '後ろ投げ',
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      stats: { requiredPlusFrame: null, position: null, evaluationRating: null },
    } as unknown as OkizemeNode;
    const character = {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      namedComboGroups: [],
      comboTrees: [],
      okizemeTrees: [{ id: 't1', label: '後ろ投げ', root: legacyRoot }],
    } as unknown as Character;

    const migrated = migrateLegacyCharacter(character);

    expect(migrated.okizemeTrees[0].root.stats).toEqual({ position: null, frameRatings: [] });
  });

  it('migrateLegacyCharacter: OkizemeStats新形式（frameRatings配列）はそのまま通し、不正な帯は除去する', () => {
    const legacyRoot = {
      id: 'root',
      label: '後ろ投げ',
      specialNote: '',
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children: [],
      stats: {
        position: 'anywhere',
        frameRatings: [
          { minFrame: 8, maxFrame: 8, rating: 5 },
          { minFrame: 'invalid', maxFrame: 6, rating: 3 }, // 不正な帯（除去される）
        ],
      },
    } as unknown as OkizemeNode;
    const character = {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      namedComboGroups: [],
      comboTrees: [],
      okizemeTrees: [{ id: 't1', label: '後ろ投げ', root: legacyRoot }],
    } as unknown as Character;

    const migrated = migrateLegacyCharacter(character);

    expect(migrated.okizemeTrees[0].root.stats).toEqual({
      position: 'anywhere',
      frameRatings: [{ minFrame: 8, maxFrame: 8, rating: 5 }],
    });
  });
});

describe('migrateLegacyCharacter: CA（クリティカルアーツ）はノードとして置かず、SA3+branchStats.usesCAで表す方針への移行（2026-10-16）', () => {
  function makeLegacyNode(id: string, moveName: string, children: MoveNode[] = []): MoveNode {
    return {
      id,
      moveName,
      attributes: [],
      specialNote: '',
      branchStats: null,
      createdBy: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      children,
    };
  }

  it('木の中に置かれた旧「CA」ノードを、SA3ノード+branchStats.usesCA=trueへ変換する', () => {
    const caNode = makeLegacyNode('ca', 'CA');
    const root = makeLegacyNode('root', '強P', [caNode]);
    const character = {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      namedComboGroups: [],
      comboTrees: [{ id: 't1', label: '強P始動', root }],
      okizemeTrees: [],
    } as unknown as Character;

    const migrated = migrateLegacyCharacter(character);

    const migratedCaNode = migrated.comboTrees[0].root.children[0];
    expect(migratedCaNode.moveName).toBe('SA3');
    expect(migratedCaNode.branchStats?.usesCA).toBe(true);
  });

  it('旧CAノードが既にbranchStatsを持っていた場合、他のフィールドは保ったままusesCAだけ追加する', () => {
    const caNode: MoveNode = {
      ...makeLegacyNode('ca', 'CA'),
      branchStats: { ...DEFAULT_BRANCH_STATS, damage: 4500 },
    };
    const root = makeLegacyNode('root', '強P', [caNode]);
    const character = {
      id: 'c1',
      name: 'テスト',
      moveList: [],
      namedComboGroups: [],
      comboTrees: [{ id: 't1', label: '強P始動', root }],
      okizemeTrees: [],
    } as unknown as Character;

    const migrated = migrateLegacyCharacter(character);

    const migratedCaNode = migrated.comboTrees[0].root.children[0];
    expect(migratedCaNode.branchStats?.damage).toBe(4500);
    expect(migratedCaNode.branchStats?.usesCA).toBe(true);
  });

  it('moveListに登録済みの「CA」枠は取り除かれる（技を選ぶ一覧には出さない）', () => {
    const character = {
      id: 'c1',
      name: 'テスト',
      moveList: [
        { id: 'sa1', name: 'SA1', category: 'superArt' },
        { id: 'sa3', name: 'SA3', category: 'superArt' },
        { id: 'ca', name: 'CA', category: 'superArt' },
      ],
      namedComboGroups: [],
      comboTrees: [],
      okizemeTrees: [],
    } as unknown as Character;

    const migrated = migrateLegacyCharacter(character);

    expect(migrated.moveList.map((move) => move.name)).toEqual(['SA1', 'SA3']);
  });
});


describe('置き攻め木の「名前付きグループ」機能（コンボ側の同機能のOkizemeNode版。2026-10-13追加）', () => {
  beforeEach(() => {
    useAppStore.setState({
      characters: createInitialCharacterRoster(),
      groupModeActive: false,
      groupModeAnchorId: null,
      groupSelectedIds: [],
      groupModeRuns: [],
      expandedGroupIds: [],
      selectedNodeId: null,
    });
  });

  function findOkizemeNodeByLabelOrNull(root: OkizemeNode, label: string): OkizemeNode | null {
    if (root.label === label) return root;
    for (const child of root.children) {
      const found = findOkizemeNodeByLabelOrNull(child, label);
      if (found) return found;
    }
    return null;
  }

  function findOkizemeNodeByLabel(root: OkizemeNode, label: string): OkizemeNode {
    const found = findOkizemeNodeByLabelOrNull(root, label);
    if (!found) throw new Error(`okizeme node not found: ${label}`);
    return found;
  }

  function buildOkizemeChainTree(characterId: string) {
    const store = useAppStore.getState();
    const treeId = store.createOkizemeTree(characterId, '後ろ投げ');
    const rootId = getCharacter(characterId).okizemeTrees.find((t) => t.id === treeId)!.root.id;

    const aId = store.addOkizemeChildNode(characterId, treeId, rootId, 'a');
    const bId = store.addOkizemeChildNode(characterId, treeId, aId, 'b');
    const cId = store.addOkizemeChildNode(characterId, treeId, bId, 'c');
    const dId = store.addOkizemeChildNode(characterId, treeId, cId, 'd');

    return { treeId, rootId, aId, bId, cId, dId };
  }

  it('起点から続く区間に名前を付けると、対象ノードすべてに同じgroupIdが付き、カタログに追加される', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const { treeId, aId, bId, cId } = buildOkizemeChainTree(characterId);

    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmOkizemeGroupSelection(characterId, '後ろ投げ共通');

    const character = getCharacter(characterId);
    const tree = character.okizemeTrees.find((t) => t.id === treeId)!;
    const a = findOkizemeNodeByLabel(tree.root, 'a');
    const b = findOkizemeNodeByLabel(tree.root, 'b');
    const c = findOkizemeNodeByLabel(tree.root, 'c');
    const d = findOkizemeNodeByLabel(tree.root, 'd');

    expect(a.id).toBe(aId);
    expect(a.groupId).toBeDefined();
    expect(a.groupId).toBe(b.groupId);
    expect(a.groupId).toBe(c.groupId);
    expect(d.groupId).toBeUndefined(); // 選択範囲外は影響を受けない

    expect(character.namedOkizemeGroups).toHaveLength(1);
    expect(character.namedOkizemeGroups[0].name).toBe('後ろ投げ共通');

    expect(useAppStore.getState().groupModeAnchorId).toBeNull();
    expect(useAppStore.getState().groupSelectedIds).toEqual([]);
  });

  it('別の木で同名グループを付けると、同じgroupId（同じカタログ項目）が再利用される', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const first = buildOkizemeChainTree(characterId);
    useAppStore.getState().startGroupMode(first.aId);
    useAppStore.getState().setGroupSelectedIds([first.bId, first.cId]);
    useAppStore.getState().confirmOkizemeGroupSelection(characterId, '後ろ投げ共通');

    const second = buildOkizemeChainTree(characterId);
    useAppStore.getState().startGroupMode(second.aId);
    useAppStore.getState().setGroupSelectedIds([second.bId, second.cId]);
    useAppStore.getState().confirmOkizemeGroupSelection(characterId, '後ろ投げ共通');

    const character = getCharacter(characterId);
    expect(character.namedOkizemeGroups).toHaveLength(1); // カタログは増えない

    const firstA = findOkizemeNodeByLabel(character.okizemeTrees[0].root, 'a');
    const secondA = findOkizemeNodeByLabel(character.okizemeTrees[1].root, 'a');
    expect(firstA.groupId).toBe(secondA.groupId);
  });

  it('renameOkizemeGroup: groupIdは変えずに名前だけ変更する', () => {
    const characterId = useAppStore.getState().characters[0].id;
    const { aId, bId, cId } = buildOkizemeChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmOkizemeGroupSelection(characterId, '後ろ投げ共通');

    const groupId = getCharacter(characterId).namedOkizemeGroups[0].id;
    useAppStore.getState().renameOkizemeGroup(characterId, groupId, '改名後');

    const character = getCharacter(characterId);
    expect(character.namedOkizemeGroups[0].id).toBe(groupId);
    expect(character.namedOkizemeGroups[0].name).toBe('改名後');
    expect(findOkizemeNodeByLabel(character.okizemeTrees[0].root, 'a').groupId).toBe(groupId);
  });

  it('ungroupOkizemeNodeで区間全体のgroupIdが解除される（カタログ自体は残る）', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const { treeId, aId, bId, cId } = buildOkizemeChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmOkizemeGroupSelection(characterId, '後ろ投げ共通');

    // 区間の途中(b)から解除しても、区間全体(a,b,c)が解除される
    useAppStore.getState().ungroupOkizemeNode(characterId, treeId, bId);

    const character = getCharacter(characterId);
    const tree = character.okizemeTrees.find((t) => t.id === treeId)!;
    expect(findOkizemeNodeByLabel(tree.root, 'a').groupId).toBeUndefined();
    expect(findOkizemeNodeByLabel(tree.root, 'b').groupId).toBeUndefined();
    expect(findOkizemeNodeByLabel(tree.root, 'c').groupId).toBeUndefined();
    expect(character.namedOkizemeGroups).toHaveLength(1); // カタログ自体は残る
  });

  it('addOkizemeChildNodeは親のgroupIdを新しい子へ自動継承する。detachOkizemeNodeFromGroupで指定ノード(+同groupIdの子孫)だけを切り離せる', () => {
    const characterId = useAppStore.getState().characters[0].id;

    const { treeId, aId, bId, cId } = buildOkizemeChainTree(characterId);
    useAppStore.getState().startGroupMode(aId);
    useAppStore.getState().setGroupSelectedIds([bId, cId]);
    useAppStore.getState().confirmOkizemeGroupSelection(characterId, '後ろ投げ共通');

    // cの下に新しく足した択は、親のgroupIdを自動継承してグループの一部として作られる
    useAppStore.getState().addOkizemeChildNode(characterId, treeId, cId, 'e');
    const fId = useAppStore.getState().addOkizemeChildNode(characterId, treeId, cId, 'f');

    useAppStore.getState().detachOkizemeNodeFromGroup(characterId, treeId, fId);

    const character = getCharacter(characterId);
    const tree = character.okizemeTrees.find((t) => t.id === treeId)!;
    const groupId = character.namedOkizemeGroups[0].id;

    expect(findOkizemeNodeByLabel(tree.root, 'f').groupId).toBeUndefined();
    expect(findOkizemeNodeByLabel(tree.root, 'a').groupId).toBe(groupId);
    expect(findOkizemeNodeByLabel(tree.root, 'c').groupId).toBe(groupId);
    expect(findOkizemeNodeByLabel(tree.root, 'e').groupId).toBe(groupId);
  });
});
