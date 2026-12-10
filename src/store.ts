// src/store.ts

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User } from '@supabase/supabase-js';
import { CANCEL_TYPES, COMMAND_BUTTONS, COMMAND_DIRECTIONS, OKIZEME_POSITIONS, SUPER_ART_LEVELS } from './types';
import type {
  CancelType,
  Character,
  SuperArtLevel,
  ComboBranchStats,
  ComboTree,
  CommandButton,
  CommandDirection,
  FinishingMoveOption,
  MoveCategory,
  MoveCommand,
  MoveDefinition,
  MoveHitStats,
  MoveNode,
  MoveStats,
  MoveStatsDatabase,
  MoveStrength,
  NamedComboGroup,
  NodeAttribute,
  OkizemeFrameRating,
  OkizemeNode,
  OkizemePosition,
  OkizemeStats,
  OkizemeTree,
  Rating5,
  SpecialMoveStrengthMode,
} from './types';
import { supabase } from './utils/supabaseClient';
import { createInitialCharacterRoster, createDefaultSuperArtMoves } from './data/characterRoster';
import { MOVE_STATS_SEED } from './data/moveStatsSeed';
import { TUTORIAL_CHARACTER_ID, createTutorialCharacter } from './data/tutorialCharacter';
import { canEditMoveStatsLocally, canEditMoveDefinitionsLocally } from './utils/localEditAccess';
import { mergeMoveListWithSeed } from './utils/moveListMerge';
import { SHOWCASE_CHARACTERS } from './data/comboShowcase';
import { findNode, buildParentMap, collectGroupChain } from './lib/tree';
import { findNodeInComboTrees } from './utils/comboTreeSearch';
import { findNodeInOkizemeTrees } from './utils/okizemeTreeSearch';
import { collectChain, findMatchingChains } from './utils/chainMatch';
import { RUSH_HIGHLIGHT_MOVE_NAMES } from './utils/nodeVisualStyle';
import { markGuestTutorialSeen, clearGuestTutorialSeen } from './utils/guestTutorialSession';
import { DEFAULT_BRANCH_STATS, createDefaultFinishingMoveOption } from './utils/branchStatsDefaults';

/**
 * moveList（技の登録情報）を読み込み時に技登録情報の正本（MOVE_DEFINITIONS_SEED）と
 * 突き合わせる。ローカル編集中（canEditMoveDefinitionsLocally）は自分の下書きが
 * シードへ上書きされて消えないよう、そのまま使う。それ以外は常にシードをマージする
 * （moveStatsDatabaseの「canEditMoveStatsLocally時だけローカル優先」と同じ考え方。
 * src/utils/moveListMerge.ts参照）
 */
function resolveMoveListForLoad(moveList: MoveDefinition[], characterId: string): MoveDefinition[] {
  return canEditMoveDefinitionsLocally() ? moveList : mergeMoveListWithSeed(moveList, characterId);
}

/**
 * 保存済みキャラデータを現行スキーマに合わせて補完する（読み込み時の移行措置）。
 * - SA1〜3の初期枠: この機能の実装前に保存されたキャラには入っていない
 * - namedComboGroups: グループ化機能の実装前に保存されたキャラには存在しない
 */
export function migrateLegacyCharacter(character: Character): Character {
  const hasSuperArtMove = character.moveList.some((move) => move.category === 'superArt');

  let moveList = character.moveList;
  if (!hasSuperArtMove) {
    moveList = [...moveList, ...createDefaultSuperArtMoves()];
  }
  // CAは技を選ぶ一覧には出さず、SA3ノードのbranchStats.usesCAで表す方針に変更した
  // （2026-10-16ユーザー指摘）。登録済みの「CA」枠が残っていれば取り除く
  // （normalizeMoveNodeが同時に、木の中にあった旧CAノードをSA3+usesCAへ変換する）
  moveList = moveList.filter((move) => !(move.category === 'superArt' && move.name === 'CA'));

  return {
    ...character,
    moveList,
    namedComboGroups: Array.isArray(character.namedComboGroups) ? character.namedComboGroups : [],
    // comboTrees自体は保存時点で既に正しいCharacter型を満たしているはずだが、フィールドの
    // 型を変更した際（startingMoveOptions: string[]→string[][]等）に、変更前に保存された
    // localStorageの中身がそのまま古い形で残っていることがある。JSONインポート時と同じ
    // normalizeComboTree/normalizeMoveNodeを通し、アプリを開くたびに現行スキーマへ
    // 補正する（2026-08-30: この後方互換漏れがキャラ選択直後の白画面バグの原因だった）
    comboTrees: character.comboTrees
      .map((tree) => normalizeComboTree(tree))
      .filter((tree): tree is ComboTree => tree !== null),
    // okizemeTrees: この機能の実装前に保存されたキャラには存在しない
    okizemeTrees: (Array.isArray(character.okizemeTrees) ? character.okizemeTrees : [])
      .map((tree) => normalizeOkizemeTree(tree))
      .filter((tree): tree is OkizemeTree => tree !== null),
    // namedOkizemeGroups: この機能の実装前に保存されたキャラには存在しない
    namedOkizemeGroups: Array.isArray(character.namedOkizemeGroups) ? character.namedOkizemeGroups : [],
  };
}

// ── ヘルパー関数 ────────────────────────────────────────────────────────────

const VALID_MOVE_CATEGORIES: MoveCategory[] = [
  'normal',
  'air',
  'unique',
  'special',
  'superArt',
  'system',
];

const VALID_MOVE_STRENGTHS: MoveStrength[] = ['弱', '中', '強', 'OD'];

const VALID_SPECIAL_MOVE_STRENGTH_MODES: SpecialMoveStrengthMode[] = ['none', 'normalOd', 'level', 'fixed'];

/**
 * 2026-08-30に`startingMoveName: string | null`を`startingMoveNames: string[] | null`へ
 * 変更した際の移行措置。旧フィールドのまま保存されたデータ(このセッション中に作成された
 * ものを含む)を読み込んでも、選択済みの始動技が消えて見えないようにする。
 *
 * 2026-09-29に追加したisDamageAutoSynced等（damage/opponentDGaugeChip/dGaugeChange/
 * saGaugeGainが自動計算値に追従したままかどうか）の移行措置も兼ねる。この4フィールドを
 * 持たない旧データは、既に値が入っている（null以外）欄はこれまで通り「固定（手動入力済み
 * かもしれない値）」として扱いfalseに、未入力（null）の欄はtrueにする。true一括にすると、
 * 既に手で補正済みだった値が次回開いた時にまとめて自動計算値へ上書きされてしまうため
 * （このケースの判別が付かない以上、安全側＝従来通り上書きしない、に倒す）
 */
function migrateComboBranchStats(stats: ComboBranchStats): ComboBranchStats {
  const legacy = stats as ComboBranchStats & {
    startingMoveName?: string | null;
    isDamageAutoSynced?: boolean;
    isOpponentDGaugeChipAutoSynced?: boolean;
    isDGaugeChangeAutoSynced?: boolean;
    isSaGaugeGainAutoSynced?: boolean;
    // 2026-10-03に単一のfinishingSuperArtName/finishingMoveSpecialVariant(文字列)から
    // finishingMoveOptions(配列)へ変更した際の移行措置。旧フィールドのまま保存された
    // データを読み込んでも、登録済みの技が消えて見えないようにする
    finishingSuperArtName?: string | null;
    finishingMoveSpecialVariant?: string | null;
    finishingMoveOptions?: FinishingMoveOption[];
    // 2026-10-09に「投げ間合い」を廃止し「起き攻め可能」を意味の反転した「置き攻め不可」
    // （okizemeUnavailable）へ置き換えた際の移行措置。isThrowRangeは単に読み捨てる。
    // canOkizemeは「可能」だった情報を「不可」の意味を持つ新フィールドへそのまま流用すると
    // 意味が反転してしまうため引き継がず、新フィールドは常にデフォルト値（false＝不可では
    // ない）から始める
    isThrowRange?: boolean;
    canOkizeme?: boolean;
    // 2026-11-05に廃止し、node.resolvedBundledMoveNameへ移した（normalizeMoveNode参照）。
    // ここでは単に読み捨てて、返り値のbranchStatsに死んだフィールドとして残らないようにする
    resolvedSuperArtName?: string | null;
  };
  const startingMoveNames = Array.isArray(legacy.startingMoveNames)
    ? stats.startingMoveNames
    : legacy.startingMoveName
      ? [legacy.startingMoveName]
      : null;
  const rawFinishingMoveOptions = Array.isArray(legacy.finishingMoveOptions)
    ? legacy.finishingMoveOptions
    : legacy.finishingSuperArtName
      ? [{ name: legacy.finishingSuperArtName, specialVariant: legacy.finishingMoveSpecialVariant ?? null }]
      : [];
  // 2026-10-03に技ごとの評価・記録項目（damageRating等）を追加する前の形式（name/specialVariant
  // だけを持つ）のまま保存されたデータも、各項目を未入力のデフォルト値で補ってから使う
  const finishingMoveOptions = rawFinishingMoveOptions.map((option) => {
    // isThrowRange/canOkizeme廃止前の旧データは、上の全体のokizemeUnavailableと同じ理由で
    // 意味の反転を避けるため引き継がない（読み捨てる）
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- restから意図的に除外するためだけに分割代入
    const { isThrowRange, canOkizeme, ...cleanOption } = option as FinishingMoveOption & {
      isThrowRange?: boolean;
      canOkizeme?: boolean;
    };
    return {
      ...createDefaultFinishingMoveOption(cleanOption.name, cleanOption.specialVariant ?? null),
      ...cleanOption,
    };
  });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- restから意図的に除外するためだけに分割代入
  const { isThrowRange, canOkizeme, resolvedSuperArtName, ...cleanStats } = legacy;
  return {
    ...cleanStats,
    startingMoveNames,
    finishingMoveOptions,
    okizemeUnavailable: typeof legacy.okizemeUnavailable === 'boolean' ? legacy.okizemeUnavailable : false,
    // 2026-10-09追加。旧データは持たないフィールドのため、非オプショナル型でも実際には
    // undefinedになり得る。isOkizemeFromLibraryのデフォルトはfalse（＝従来通りの「特別」挙動）
    isOkizemeFromLibrary:
      typeof legacy.isOkizemeFromLibrary === 'boolean' ? legacy.isOkizemeFromLibrary : false,
    linkedOkizemeNodeRef: legacy.linkedOkizemeNodeRef ?? null,
    isDamageAutoSynced:
      typeof legacy.isDamageAutoSynced === 'boolean' ? legacy.isDamageAutoSynced : stats.damage === null,
    isOpponentDGaugeChipAutoSynced:
      typeof legacy.isOpponentDGaugeChipAutoSynced === 'boolean'
        ? legacy.isOpponentDGaugeChipAutoSynced
        : stats.opponentDGaugeChip === null,
    isDGaugeChangeAutoSynced:
      typeof legacy.isDGaugeChangeAutoSynced === 'boolean'
        ? legacy.isDGaugeChangeAutoSynced
        : stats.dGaugeChange === null,
    isSaGaugeGainAutoSynced:
      typeof legacy.isSaGaugeGainAutoSynced === 'boolean'
        ? legacy.isSaGaugeGainAutoSynced
        : stats.saGaugeGain === null,
  };
}

/** インポートしたJSONの1ノード分を、現行スキーマに合わせて正規化する（壊れたファイルでも落ちないようにする） */
function normalizeMoveNode(node: Partial<MoveNode>): MoveNode {
  // CAは「SA3を最後に選ぶ時の性能違い」であり、木の中に独立したノードとして置くものでは
  // ないという方針に変更したため、旧データでCAがノードとして置かれていた場合は
  // SA3ノード+branchStats.usesCA=trueへ読み込み時に変換する（2026-10-16ユーザー指摘）。
  // 技データ(moveStatsDatabase)側の「CA」キーはcomboGaugeCalc.tsのlookupMoveNameが
  // usesCAを見て引き直すため、そのまま残しておけば計算は変わらず動く
  const isLegacyCANode = node.moveName === 'CA';

  return {
    id: typeof node.id === 'string' && node.id ? node.id : makeId(),
    moveName: isLegacyCANode ? 'SA3' : typeof node.moveName === 'string' ? node.moveName : '（技名未設定）',
    displayName: typeof node.displayName === 'string' ? node.displayName : undefined,
    attributes: Array.isArray(node.attributes) ? (node.attributes as NodeAttribute[]) : [],
    specialNote: typeof node.specialNote === 'string' ? node.specialNote : '',
    branchStats: isLegacyCANode
      ? { ...(node.branchStats ? migrateComboBranchStats(node.branchStats) : DEFAULT_BRANCH_STATS), usesCA: true }
      : node.branchStats
        ? migrateComboBranchStats(node.branchStats)
        : null,
    createdBy: typeof node.createdBy === 'string' ? node.createdBy : '',
    createdAt: typeof node.createdAt === 'string' ? node.createdAt : new Date().toISOString(),
    children: Array.isArray(node.children)
      ? node.children.map((child) => normalizeMoveNode(child as Partial<MoveNode>))
      : [],
    groupId: typeof node.groupId === 'string' && node.groupId ? node.groupId : undefined,
    usesOD: node.usesOD === true ? true : undefined,
    recordsBranchStats: node.recordsBranchStats === true ? true : undefined,
    hitIndices: (() => {
      if (!Array.isArray(node.hitIndices)) return undefined;
      const filtered = node.hitIndices.filter(
        (n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0,
      );
      return filtered.length > 0 ? filtered : undefined;
    })(),
    startingMoveOptions: (() => {
      const raw = node.startingMoveOptions as unknown;
      if (!Array.isArray(raw)) return undefined;
      const filtered = raw
        .map((candidate: unknown): string[] => {
          // 旧形式(string[]、1候補=1技のみ)からの後方互換: 単一の技名を1要素の並びとして扱う
          if (typeof candidate === 'string') return [candidate];
          if (!Array.isArray(candidate)) return [];
          return candidate.filter(
            (name): name is string => typeof name === 'string' && name.trim().length > 0,
          );
        })
        .filter((chain) => chain.length > 0);
      return filtered.length > 0 ? filtered : undefined;
    })(),
    // 2026-11-05に「束ねたノードで実際に使ったのはどれか」の記録先を、枝の終端限定の
    // ComboBranchStats.resolvedSuperArtNameからノード自身のresolvedBundledMoveNameへ
    // 移した際の移行措置。旧データ（branchStats.resolvedSuperArtNameに入ったまま）を
    // 読み込んでも選択済みの内容が消えて見えないようにする
    resolvedBundledMoveName:
      typeof node.resolvedBundledMoveName === 'string'
        ? node.resolvedBundledMoveName
        : ((node.branchStats as { resolvedSuperArtName?: string | null } | null | undefined)
            ?.resolvedSuperArtName ?? undefined),
    bundleNote: typeof node.bundleNote === 'string' ? node.bundleNote : undefined,
  };
}

function normalizeComboTree(tree: Partial<ComboTree>): ComboTree | null {
  if (!tree.root) return null;

  return {
    id: typeof tree.id === 'string' && tree.id ? tree.id : makeId(),
    label: typeof tree.label === 'string' ? tree.label : '無題の木',
    root: normalizeMoveNode(tree.root as Partial<MoveNode>),
  };
}

function normalizeRating5(value: unknown): Rating5 | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
    ? (value as Rating5)
    : null;
}

function normalizeOkizemeFrameRating(value: unknown): OkizemeFrameRating | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<OkizemeFrameRating>;
  if (typeof v.minFrame !== 'number' || typeof v.maxFrame !== 'number') return null;
  return { minFrame: v.minFrame, maxFrame: v.maxFrame, rating: normalizeRating5(v.rating) };
}

/**
 * 2026-10-13に単一のrequiredPlusFrame/evaluationRatingから、複数帯のframeRatingsへ
 * 変更した際の移行措置。旧形式のまま保存されたデータ（このアプリを開くたびに通る
 * migrateLegacyCharacter経由で正規化される）を読み込んでも、登録済みの内容が消えて
 * 見えないようにする（migrateComboBranchStatsと同じ考え方）
 */
function normalizeOkizemeStats(value: unknown): OkizemeStats {
  const s = (value && typeof value === 'object' ? value : {}) as Partial<OkizemeStats> & {
    requiredPlusFrame?: unknown; // 旧フィールド
    evaluationRating?: unknown; // 旧フィールド
  };
  const position = OKIZEME_POSITIONS.includes(s.position as OkizemePosition)
    ? (s.position as OkizemePosition)
    : null;

  if (Array.isArray(s.frameRatings)) {
    const frameRatings = s.frameRatings
      .map((entry) => normalizeOkizemeFrameRating(entry))
      .filter((entry): entry is OkizemeFrameRating => entry !== null);
    return { position, frameRatings };
  }

  // 旧形式（単一フレーム+単一評価）。requiredPlusFrameが数値の場合のみ1件の帯
  // （min=max=その値）として引き継ぐ
  if (typeof s.requiredPlusFrame === 'number') {
    return {
      position,
      frameRatings: [
        { minFrame: s.requiredPlusFrame, maxFrame: s.requiredPlusFrame, rating: normalizeRating5(s.evaluationRating) },
      ],
    };
  }

  return { position, frameRatings: [] };
}

/** インポートしたJSONの置き攻めノード1件を、現行スキーマに合わせて正規化する */
function normalizeOkizemeNode(node: Partial<OkizemeNode>): OkizemeNode {
  return {
    id: typeof node.id === 'string' && node.id ? node.id : makeId(),
    label: typeof node.label === 'string' ? node.label : '（名称未設定）',
    specialNote: typeof node.specialNote === 'string' ? node.specialNote : '',
    stats: normalizeOkizemeStats(node.stats),
    createdBy: typeof node.createdBy === 'string' ? node.createdBy : '',
    createdAt: typeof node.createdAt === 'string' ? node.createdAt : new Date().toISOString(),
    children: Array.isArray(node.children)
      ? node.children.map((child) => normalizeOkizemeNode(child as Partial<OkizemeNode>))
      : [],
    groupId: typeof node.groupId === 'string' && node.groupId ? node.groupId : undefined,
  };
}

function normalizeOkizemeTree(tree: Partial<OkizemeTree>): OkizemeTree | null {
  if (!tree.root) return null;

  return {
    id: typeof tree.id === 'string' && tree.id ? tree.id : makeId(),
    label: typeof tree.label === 'string' ? tree.label : '無題の木',
    root: normalizeOkizemeNode(tree.root as Partial<OkizemeNode>),
  };
}

function normalizeMoveCommand(value: unknown): MoveCommand | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const command = value as Partial<MoveCommand> & { kind?: unknown };

  if (command.kind === 'automatic') return { kind: 'automatic' };

  if (command.kind !== 'input') return undefined;

  const directions = Array.isArray(command.directions)
    ? command.directions.filter((d): d is CommandDirection => COMMAND_DIRECTIONS.includes(d as CommandDirection))
    : [];
  const button = COMMAND_BUTTONS.includes(command.button as CommandButton)
    ? (command.button as CommandButton)
    : null;
  const buttonStrength = VALID_MOVE_STRENGTHS.includes(command.buttonStrength as MoveStrength)
    ? (command.buttonStrength as MoveStrength)
    : undefined;

  // directionsは0個でもよい（ボタンのみで発動する技）。kind==='input'自体が「未登録」との
  // 区別になっているため、ここでは0個を理由に弾かない
  if (!button) return undefined;
  return { kind: 'input', directions, button, buttonStrength };
}

function normalizeMoveDefinition(move: Partial<MoveDefinition>): MoveDefinition | null {
  if (typeof move.name !== 'string' || !move.name) return null;

  const category = VALID_MOVE_CATEGORIES.includes(move.category as MoveCategory)
    ? (move.category as MoveCategory)
    : 'unique';

  const specialVariantOptions = Array.isArray(move.specialVariantOptions)
    ? move.specialVariantOptions.filter((option): option is string => typeof option === 'string')
    : [];

  const specialVariantsByStrength: Partial<Record<MoveStrength, string[]>> = {};
  if (move.specialVariantsByStrength && typeof move.specialVariantsByStrength === 'object') {
    for (const strength of VALID_MOVE_STRENGTHS) {
      const options = (move.specialVariantsByStrength as Record<string, unknown>)[strength];
      if (!Array.isArray(options)) continue;
      const filtered = options.filter((option): option is string => typeof option === 'string');
      if (filtered.length > 0) specialVariantsByStrength[strength] = filtered;
    }
  }

  const specialVariantButtonStrengths: Partial<Record<string, MoveStrength>> = {};
  if (move.specialVariantButtonStrengths && typeof move.specialVariantButtonStrengths === 'object') {
    for (const [variant, strength] of Object.entries(
      move.specialVariantButtonStrengths as Record<string, unknown>,
    )) {
      if (typeof variant === 'string' && VALID_MOVE_STRENGTHS.includes(strength as MoveStrength)) {
        specialVariantButtonStrengths[variant] = strength as MoveStrength;
      }
    }
  }

  return {
    id: typeof move.id === 'string' && move.id ? move.id : makeId(),
    name: move.name,
    category,
    shortName: typeof move.shortName === 'string' && move.shortName ? move.shortName : undefined,
    hasSpecialVariant: move.hasSpecialVariant === true ? true : undefined,
    specialVariantOptions: specialVariantOptions.length > 0 ? specialVariantOptions : undefined,
    specialVariantsByStrength:
      Object.keys(specialVariantsByStrength).length > 0 ? specialVariantsByStrength : undefined,
    specialVariantButtonStrengths:
      Object.keys(specialVariantButtonStrengths).length > 0 ? specialVariantButtonStrengths : undefined,
    finishesComboOnSelect: move.finishesComboOnSelect === true ? true : undefined,
    // 旧hasFlatVariants: trueで保存された下書きも、そのまま'level'として引き継ぐ
    strengthMode: VALID_SPECIAL_MOVE_STRENGTH_MODES.includes(
      move.strengthMode as SpecialMoveStrengthMode,
    )
      ? (move.strengthMode as SpecialMoveStrengthMode)
      : (move as { hasFlatVariants?: boolean }).hasFlatVariants === true
        ? 'level'
        : undefined,
    fixedStrength: VALID_MOVE_STRENGTHS.includes(move.fixedStrength as MoveStrength)
      ? (move.fixedStrength as MoveStrength)
      : undefined,
    requiredPrecedingMoveStrength: VALID_MOVE_STRENGTHS.includes(
      move.requiredPrecedingMoveStrength as MoveStrength,
    )
      ? (move.requiredPrecedingMoveStrength as MoveStrength)
      : undefined,
    excludesPrecedingMoveFromDamage: move.excludesPrecedingMoveFromDamage === true ? true : undefined,
    command: normalizeMoveCommand(move.command),
  };
}

function normalizeNamedComboGroup(group: Partial<NamedComboGroup>): NamedComboGroup | null {
  if (typeof group.name !== 'string' || !group.name) return null;

  return {
    id: typeof group.id === 'string' && group.id ? group.id : makeId(),
    name: group.name,
    purpose: typeof group.purpose === 'string' && group.purpose ? group.purpose : undefined,
  };
}

const toNullableNumber = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null);

function normalizeMoveHitStats(value: unknown): MoveHitStats {
  const s = (value && typeof value === 'object' ? value : {}) as Partial<MoveHitStats>;
  return {
    damage: toNullableNumber(s.damage),
    modifier: typeof s.modifier === 'string' ? s.modifier : '',
    dGaugeGain: toNullableNumber(s.dGaugeGain),
    saGaugeGain: toNullableNumber(s.saGaugeGain),
    dGaugeChip: toNullableNumber(s.dGaugeChip),
    dGaugeChipPunishCounter: toNullableNumber(s.dGaugeChipPunishCounter),
    minDamageGuaranteePercent: toNullableNumber(s.minDamageGuaranteePercent),
    dGaugeGainDuringRush: toNullableNumber(s.dGaugeGainDuringRush),
    cancelType: CANCEL_TYPES.includes(s.cancelType as CancelType) ? (s.cancelType as CancelType) : null,
    cancelableSuperArts: Array.isArray(s.cancelableSuperArts)
      ? s.cancelableSuperArts.filter((level): level is SuperArtLevel => SUPER_ART_LEVELS.includes(level as SuperArtLevel))
      : [],
  };
}

function normalizeMoveStatsEntry(value: unknown): MoveStats {
  const s = (value && typeof value === 'object' ? value : {}) as Partial<MoveStats>;
  const hits = Array.isArray(s.hits) ? s.hits.map(normalizeMoveHitStats) : [];
  return {
    isMultiHit: s.isMultiHit === true,
    hits: hits.length > 0 ? hits : [normalizeMoveHitStats(undefined)],
    cancelableSuperArtNames: Array.isArray(s.cancelableSuperArtNames)
      ? s.cancelableSuperArtNames.filter((name): name is string => typeof name === 'string')
      : [],
    sharesModifierAcrossHits: s.sharesModifierAcrossHits === true,
  };
}

/** インポートしたJSONの技データベース全体（キャラID→技名→技データ）を正規化する */
function normalizeMoveStatsDatabase(value: unknown): MoveStatsDatabase {
  if (!value || typeof value !== 'object') return {};

  const result: MoveStatsDatabase = {};
  for (const [characterId, moves] of Object.entries(value as Record<string, unknown>)) {
    if (!moves || typeof moves !== 'object') continue;

    const moveEntries: Record<string, MoveStats> = {};
    for (const [moveName, stats] of Object.entries(moves as Record<string, unknown>)) {
      moveEntries[moveName] = normalizeMoveStatsEntry(stats);
    }
    result[characterId] = moveEntries;
  }
  return result;
}

/** インポートしたキャラ1人分を正規化する。壊れている項目は現在の値（fallback）を維持する */
function normalizeImportedCharacter(imported: Partial<Character>, fallback: Character): Character {
  return {
    id: fallback.id,
    name: typeof imported.name === 'string' && imported.name ? imported.name : fallback.name,
    imageUrl: typeof imported.imageUrl === 'string' ? imported.imageUrl : fallback.imageUrl,
    moveList: resolveMoveListForLoad(
      Array.isArray(imported.moveList)
        ? imported.moveList
            .map((move) => normalizeMoveDefinition(move as Partial<MoveDefinition>))
            .filter((move): move is MoveDefinition => move !== null)
            // CAは技を選ぶ一覧には出さない方針（migrateLegacyCharacter参照）
            .filter((move) => !(move.category === 'superArt' && move.name === 'CA'))
        : fallback.moveList,
      fallback.id,
    ),
    comboTrees: Array.isArray(imported.comboTrees)
      ? imported.comboTrees
          .map((tree) => normalizeComboTree(tree as Partial<ComboTree>))
          .filter((tree): tree is ComboTree => tree !== null)
      : fallback.comboTrees,
    namedComboGroups: Array.isArray(imported.namedComboGroups)
      ? imported.namedComboGroups
          .map((group) => normalizeNamedComboGroup(group as Partial<NamedComboGroup>))
          .filter((group): group is NamedComboGroup => group !== null)
      : fallback.namedComboGroups,
    okizemeTrees: Array.isArray(imported.okizemeTrees)
      ? imported.okizemeTrees
          .map((tree) => normalizeOkizemeTree(tree as Partial<OkizemeTree>))
          .filter((tree): tree is OkizemeTree => tree !== null)
      : fallback.okizemeTrees,
    namedOkizemeGroups: Array.isArray(imported.namedOkizemeGroups)
      ? imported.namedOkizemeGroups
          .map((group) => normalizeNamedComboGroup(group as Partial<NamedComboGroup>))
          .filter((group): group is NamedComboGroup => group !== null)
      : fallback.namedOkizemeGroups,
    createdBy: typeof imported.createdBy === 'string' ? imported.createdBy : fallback.createdBy,
    createdAt: typeof imported.createdAt === 'string' ? imported.createdAt : fallback.createdAt,
    updatedAt: new Date().toISOString(),
  };
}

const makeId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2);

/**
 * 「汎用コンボ」のroot（MoveNode.startingMoveOptions持ち）は、複数の候補技のうちどれかが
 * 入る空欄という位置づけであり、特定の技名を名乗るのは不自然（2026-08-30ユーザー指摘）。
 * ラベル(tree.label)の内容に関わらず、rootのmoveNameは常にこのプレースホルダ文字列にする
 * （「（技名未設定）」と同じ「実技ではない」ことを示す括弧書きの慣例に合わせる）
 */
const GENERIC_STARTER_PLACEHOLDER_NAME = '（始動技）';

function makeMoveNode(
  moveName: string,
  attributes: NodeAttribute[],
  createdBy: string,
  displayName?: string,
): MoveNode {
  return {
    id: makeId(),
    moveName: moveName.trim() || '（技名未設定）',
    displayName: displayName?.trim() || undefined,
    attributes,
    specialNote: '',
    branchStats: null,
    createdBy,
    createdAt: new Date().toISOString(),
    children: [],
  };
}

/** 「ラッシュ」属性を持てない技カテゴリ（2026-08-30ユーザー指定: 必殺技・SA。CAもsuperArt扱いのため含む） */
const RUSH_INELIGIBLE_CATEGORIES: MoveCategory[] = ['special', 'superArt'];

/**
 * このノードの技が必殺技・SA(CA含む)かどうか。これらは「ラッシュ」属性を持てない仕様
 * （2026-08-30ユーザー指定）のため、addChildNode/setNodeAttributesの両方から使う。
 * 通常技(normal)・特殊技(unique)等はキャラ共通/キャラ固有どちらでも対象外（false）
 */
function isRushIneligibleMove(moveName: string, moveList: MoveDefinition[]): boolean {
  return moveList.some(
    (move) => RUSH_INELIGIBLE_CATEGORIES.includes(move.category) && moveName.includes(move.name),
  );
}

// ── 木構造操作ヘルパー（MoveNode版。Rootedのstore.tsと同じ考え方） ────────────

function mapMoveNode(
  node: MoveNode,
  targetId: string,
  fn: (n: MoveNode) => MoveNode,
): MoveNode {
  if (node.id === targetId) return fn(node);

  return {
    ...node,
    children: node.children.map((child) => mapMoveNode(child, targetId, fn)),
  };
}

function findMoveNodeParent(
  node: MoveNode,
  targetId: string,
): { parent: MoveNode; index: number } | null {
  const index = node.children.findIndex((child) => child.id === targetId);
  if (index !== -1) return { parent: node, index };

  for (const child of node.children) {
    const result = findMoveNodeParent(child, targetId);
    if (result) return result;
  }

  return null;
}

function removeMoveNode(root: MoveNode, targetId: string): MoveNode {
  return {
    ...root,
    children: root.children
      .filter((child) => child.id !== targetId)
      .map((child) => removeMoveNode(child, targetId)),
  };
}

/** 木全体を辿り、moveNameに旧名(oldName)が含まれるノードがあれば新名(newName)に置き換える。
 * `${強度}${技名}`・`${技名}(${特殊性能})`のどちらの焼き込みパターンでも対応できるよう、
 * 完全一致ではなく部分文字列として置換する（renameMoveDefinition参照） */
function renameMoveNameInTree(node: MoveNode, oldName: string, newName: string): MoveNode {
  return {
    ...node,
    moveName: node.moveName.includes(oldName) ? node.moveName.split(oldName).join(newName) : node.moveName,
    children: node.children.map((child) => renameMoveNameInTree(child, oldName, newName)),
  };
}

/** characterId・treeId を辿って、その木の root だけを updater で差し替える */
function updateComboTreeRoot(
  characters: Character[],
  characterId: string,
  treeId: string,
  updater: (root: MoveNode) => MoveNode,
): Character[] {
  return characters.map((character) => {
    if (character.id !== characterId) return character;

    return {
      ...character,
      updatedAt: new Date().toISOString(),
      comboTrees: character.comboTrees.map((tree) =>
        tree.id === treeId ? { ...tree, root: updater(tree.root) } : tree,
      ),
    };
  });
}

function makeOkizemeNode(label: string, createdBy: string): OkizemeNode {
  return {
    id: makeId(),
    label: label.trim() || '（名称未設定）',
    specialNote: '',
    stats: { position: null, frameRatings: [] },
    createdBy,
    createdAt: new Date().toISOString(),
    children: [],
  };
}

// ── 木構造操作ヘルパー（OkizemeNode版。mapMoveNode/removeMoveNodeと同じ考え方） ──

function mapOkizemeNode(
  node: OkizemeNode,
  targetId: string,
  fn: (n: OkizemeNode) => OkizemeNode,
): OkizemeNode {
  if (node.id === targetId) return fn(node);

  return {
    ...node,
    children: node.children.map((child) => mapOkizemeNode(child, targetId, fn)),
  };
}

function findOkizemeNodeParent(
  node: OkizemeNode,
  targetId: string,
): { parent: OkizemeNode; index: number } | null {
  const index = node.children.findIndex((child) => child.id === targetId);
  if (index !== -1) return { parent: node, index };

  for (const child of node.children) {
    const result = findOkizemeNodeParent(child, targetId);
    if (result) return result;
  }

  return null;
}

function removeOkizemeNode(root: OkizemeNode, targetId: string): OkizemeNode {
  return {
    ...root,
    children: root.children
      .filter((child) => child.id !== targetId)
      .map((child) => removeOkizemeNode(child, targetId)),
  };
}

/** characterId・treeId を辿って、その置き攻め木の root だけを updater で差し替える */
function updateOkizemeTreeRoot(
  characters: Character[],
  characterId: string,
  treeId: string,
  updater: (root: OkizemeNode) => OkizemeNode,
): Character[] {
  return characters.map((character) => {
    if (character.id !== characterId) return character;

    return {
      ...character,
      updatedAt: new Date().toISOString(),
      okizemeTrees: character.okizemeTrees.map((tree) =>
        tree.id === treeId ? { ...tree, root: updater(tree.root) } : tree,
      ),
    };
  });
}

// ── Zustand ストア型 ───────────────────────────────────────────────────────

export type AppState = {
  user: User | null;
  setUser: (user: User | null) => void;

  // ゲストモード（Supabase認証を経由しないお試しログイン）
  isGuest: boolean;
  enterGuestMode: () => void;
  logout: () => Promise<void>;

  nickname: string;
  setNickname: (nickname: string) => Promise<void>;

  // 配色テーマ（ライト/ダーク）
  theme: 'dark' | 'light';
  toggleTheme: () => void;

  // コンボ木のノード表示（技名 ⇔ コマンド表記）。アプリ全体で1つの切替ボタンのため、
  // 特定の木・キャラに紐付かないグローバルな表示設定として持つ（themeと同じ考え方で
  // 永続化する。2026-10-31ユーザー要望：専門用語の多い技名ではなく、矢印＋ボタンの
  // コマンドだけでコンボを読めるようにしたい）
  commandDisplayMode: boolean;
  toggleCommandDisplayMode: () => void;

  // パッチノートモーダル
  isPatchNotesModalOpen: boolean;
  selectedPatchNoteDate: string | null;
  openPatchNotesModal: (date?: string) => void;
  closePatchNotesModal: () => void;
  setSelectedPatchNoteDate: (date: string | null) => void;

  // キャラクター選択（31枠の固定ロースター。comboTrees等は永続化されユーザーが育てていく）
  characters: Character[];
  selectedCharacterId: string | null;
  selectCharacter: (characterId: string) => void;
  goToCharacterSelect: () => void;

  // 使い方ガイド（チュートリアル）が最後まで完了したかどうか。ログイン済みアカウントは
  // このフィールドをそのままlocalStorageへ永続化する（partialize参照）。ゲストは
  // アカウントを跨いで残ると別ユーザーのログイン時にまで影響してしまうため、この
  // フィールドは使わずsessionStorage側（guestTutorialSession.ts）で完結させる
  // （2026-08-31ユーザー指定：「ゲストはタブを閉じるまで保持」）
  hasSeenTutorialIntro: boolean;
  markTutorialIntroSeen: () => void;
  // 「チュートリアルをもう一度行う」ボタン用。既視状態を解除し、チュートリアル
  // キャラクターのコンボ木を新品の状態に作り直す（実データを直接リセットする）
  resetTutorial: () => void;

  /** バックアップJSONからのインポート。id一致するキャラのみ上書きし、固定31枠の構造は保つ */
  restoreCharacters: (imported: Partial<Character>[]) => void;

  // 技データ編集画面（技ごとのダメージ・ゲージ数値。頻繁に変える想定がないため、
  // メインのコンボ編集画面とは別に、キャラ選択カードの小さなボタンからのみ入る）。
  // Characterとは独立した技データベース（moveStatsDatabase）として持ち、コンボの
  // 保存とは別に「全キャラぶんまとめて1ファイル」でエクスポート・インポートできるようにする
  moveStatsCharacterId: string | null;
  openMoveStatsEditor: (characterId: string) => void;
  closeMoveStatsEditor: () => void;

  moveStatsDatabase: MoveStatsDatabase;
  setMoveStats: (characterId: string, moveName: string, stats: MoveStats) => void;
  /** 技データベース全体をJSONから読み込み、丸ごと置き換える */
  restoreMoveStatsDatabase: (imported: unknown) => void;

  // 技マスタ（特殊技・必殺技・SAはキャラ固有。ユーザーが登録したものを再利用できる）
  addMoveDefinition: (
    characterId: string,
    category: MoveCategory,
    name: string,
    // 必殺技のみで使う、木のノード上に表示する短い呼び名
    shortName?: string,
  ) => string;
  deleteMoveDefinition: (characterId: string, moveId: string) => void;
  /**
   * 技名を変更する。SA以外（特殊技・必殺技）は、確定済みのコンボ木のノードで
   * `${強度}${技名}`や`${技名}(${特殊性能})`のように旧名を含む形で焼き込まれているため、
   * 単にmoveList側のnameを書き換えるだけでは木の表示が古い名前のまま残ってしまう。
   * そのため、同じキャラの全comboTreesのMoveNode.moveNameに旧名が含まれていれば新名に
   * 置き換え、他の技のrequiredPrecedingMoveName（旧名を参照していた場合）も合わせて
   * 更新する（2026-10-15ユーザー指摘：技名を間違えて登録した場合、削除して作り直す
   * しかなく、既存のコンボ木ノードも道連れで壊れてしまっていた）
   */
  renameMoveDefinition: (characterId: string, moveId: string, name: string) => void;
  /** 必殺技の呼び名（ノード表示用の短い名前）を編集する */
  setMoveDefinitionShortName: (characterId: string, moveId: string, shortName: string) => void;
  /** 必殺技が「特殊性能」（ストック・同時押しなど）を持つかどうかを編集する */
  setMoveDefinitionHasSpecialVariant: (
    characterId: string,
    moveId: string,
    hasSpecialVariant: boolean,
  ) => void;
  /** SAの特殊性能の選択肢一覧を編集する（空なら特殊性能の選択肢なしに戻す） */
  setMoveDefinitionSpecialVariantOptions: (
    characterId: string,
    moveId: string,
    options: string[],
  ) => void;
  /** 必殺技の、指定した強度で使える特殊性能の選択肢一覧を編集する（空ならその強度は特殊性能なしに戻す） */
  setMoveDefinitionSpecialVariantsForStrength: (
    characterId: string,
    moveId: string,
    strength: MoveStrength,
    options: string[],
  ) => void;
  /**
   * specialVariantsByStrengthの選択肢1つぶんの、コマンド表示アイコン色の上書きを編集する。
   * undefinedで上書きなし（従来通りの強度の色）に戻す
   * （types.tsのMoveDefinition.specialVariantButtonStrengths参照）
   */
  setMoveDefinitionSpecialVariantButtonStrength: (
    characterId: string,
    moveId: string,
    variant: string,
    buttonStrength: MoveStrength | undefined,
  ) => void;
  /**
   * SAが「常にコンボの締めで使う技」かどうかを編集する。trueなら特殊性能選択時に
   * ノード名へ焼き込まず、末端ノードのbranchStats側で選ばせる方式になる
   */
  setMoveDefinitionFinishesComboOnSelect: (
    characterId: string,
    moveId: string,
    finishesComboOnSelect: boolean,
  ) => void;
  /**
   * 必殺技の強度モードを編集する。undefined = 従来通り弱/中/強/ODの4強度、
   * 'none' = 強度が存在しない、'normalOd' = 無印/ODの2強度のみ、
   * 'level' = 強度ではなくspecialVariantOptionsのレベル一覧から直接選ばせる（旧hasFlatVariants）、
   * 'fixed' = 弱/中/強/ODのうち1つでしか出せない技（どの強度かはfixedStrength側で持つ）
   */
  setMoveDefinitionStrengthMode: (
    characterId: string,
    moveId: string,
    strengthMode: SpecialMoveStrengthMode | undefined,
  ) => void;
  /** strengthMode==='fixed'の技が実際に出せる唯一の強度を編集する */
  setMoveDefinitionFixedStrength: (
    characterId: string,
    moveId: string,
    fixedStrength: MoveStrength | undefined,
  ) => void;
  /**
   * 必殺技が「特定の技の直後にしか出せない派生技」かどうかの基点となる技名を編集する
   * （追加入力による追撃など、補正が別に乗るぶんを別ノードとして繋ぐための制約。
   * types.tsのMoveDefinition.requiredPrecedingMoveName参照）。空文字/undefinedで制約なしに戻す
   */
  setMoveDefinitionRequiredPrecedingMoveName: (
    characterId: string,
    moveId: string,
    requiredPrecedingMoveName: string | undefined,
  ) => void;
  /**
   * requiredPrecedingMoveNameと併用する、直前の技に求める強度（弱/中/強/OD）を編集する。
   * undefinedで強度を問わない従来通りに戻す（types.tsのMoveDefinition.requiredPrecedingMoveStrength参照）
   */
  setMoveDefinitionRequiredPrecedingMoveStrength: (
    characterId: string,
    moveId: string,
    requiredPrecedingMoveStrength: MoveStrength | undefined,
  ) => void;
  /**
   * requiredPrecedingMoveNameと併用する、「直前の技は派生のためだけに経由する技（実戦では
   * 別ヒットとして数えない）」かどうかを編集する。trueの間、ダメージ・ゲージの自動計算は
   * 直前ノードぶんを自動的に除外する（types.tsのMoveDefinition.excludesPrecedingMoveFromDamage参照）
   */
  setMoveDefinitionExcludesPrecedingMoveFromDamage: (
    characterId: string,
    moveId: string,
    excludesPrecedingMoveFromDamage: boolean,
  ) => void;
  /**
   * 必殺技のコマンド（レバー入力の方向シーケンス＋ボタン種別）を編集する。「コマンド表示」
   * 機能（専門用語なしで矢印＋色付きボタンでコンボを見せる）用。undefinedでコマンド未設定に戻す
   */
  setMoveDefinitionCommand: (
    characterId: string,
    moveId: string,
    command: MoveCommand | undefined,
  ) => void;

  // コンボ木（1キャラにつき複数持てる。始動技ごとに1本）
  /**
   * attributesは始動技自体の属性（「〜のパニカン始動」のようなカウンター/パニカン/ラッシュ始動条件を表現するため）。
   * starterMoveOptionsを渡すと「汎用コンボ」として作る（rootは実技ではなくラベルのプレースホルダになり、
   * 末端ごとに実際の始動技を選ぶまでダメージ・ゲージ自動計算は行われない。types.tsのMoveNode.startingMoveOptions参照）
   */
  createComboTree: (
    characterId: string,
    label: string,
    attributes?: NodeAttribute[],
    displayName?: string,
    starterMoveOptions?: string[][],
  ) => string;
  deleteComboTree: (characterId: string, treeId: string) => void;
  /** 木の並び順を1つ前/後ろに入れ替える（現在は追加順のみのため、手動で並び替えられるようにする） */
  moveComboTree: (characterId: string, treeId: string, direction: 'up' | 'down') => void;
  /**
   * 木のラベル（見出し表示）を変更する。rootがstartingMoveOptionsを持つ「汎用コンボ」の場合、
   * ラベルは実技を持たないrootノード自身の表示名も兼ねているため、root.moveNameも同時に
   * 差し替える（通常の木のrootは実技の参照名のため、ダメージ計算を壊さないよう変更しない）
   */
  renameComboTree: (characterId: string, treeId: string, label: string) => void;
  /**
   * 「汎用コンボ」のroot（MoveNode.startingMoveOptions）を後から編集する。
   * 空配列にすると通常の木（rootが実技）へ戻したことになる
   */
  setComboTreeStarterMoveOptions: (characterId: string, treeId: string, starterMoveOptions: string[][]) => void;

  // ノード（技）操作
  selectedNodeId: string | null;
  selectNode: (nodeId: string | null) => void;

  collapsedNodeIds: string[];
  toggleNodeExpanded: (nodeId: string) => void;

  addChildNode: (
    characterId: string,
    treeId: string,
    parentId: string,
    moveName: string,
    attributes?: NodeAttribute[],
    displayName?: string,
  ) => string;

  deleteNode: (characterId: string, treeId: string, nodeId: string) => void;

  moveNode: (
    characterId: string,
    treeId: string,
    nodeId: string,
    targetParentId: string,
    toIndex?: number,
  ) => void;

  updateNodeMoveName: (
    characterId: string,
    treeId: string,
    nodeId: string,
    moveName: string,
    displayName?: string,
  ) => void;

  updateNodeSpecialNote: (
    characterId: string,
    treeId: string,
    nodeId: string,
    specialNote: string,
  ) => void;

  setNodeAttributes: (
    characterId: string,
    treeId: string,
    nodeId: string,
    attributes: NodeAttribute[],
  ) => void;

  setNodeBranchStats: (
    characterId: string,
    treeId: string,
    nodeId: string,
    branchStats: ComboBranchStats | null,
  ) => void;

  /** 「OD版はレベル+1相当の性能になる」技（イングリッドのビーム等）で、OD版を使ったかどうか */
  setNodeUsesOD: (characterId: string, treeId: string, nodeId: string, usesOD: boolean) => void;

  /**
   * moveNameが「弱K/中K」のように「/」区切りで複数の行動を束ねたノードで、実際に使った
   * 1つを記録する。終端かどうかに関わらずノードならどこでも設定できる（types.tsの
   * MoveNode.resolvedBundledMoveName参照）。nullで未選択に戻す
   */
  setNodeResolvedBundledMoveName: (
    characterId: string,
    treeId: string,
    nodeId: string,
    resolvedBundledMoveName: string | null,
  ) => void;

  /** moveNameを「/」区切りで束ねた理由のメモ（types.tsのMoveNode.bundleNote参照）。nullで未入力に戻す */
  setNodeBundleNote: (
    characterId: string,
    treeId: string,
    nodeId: string,
    bundleNote: string | null,
  ) => void;

  /**
   * 複数ヒット技で実際に当たった段番号の一覧（1始まり）を丸ごと差し替える。
   * 空配列またはnullを渡すと「全段当たった」扱い（未設定と同じ）に戻す
   */
  setNodeHitIndices: (
    characterId: string,
    treeId: string,
    nodeId: string,
    hitIndices: number[] | null,
  ) => void;

  /** 葉ノードでなくても「コンボの情報」欄を表示・記録できるようにするフラグ（あえて途中で止めるケース用） */
  setNodeRecordsBranchStats: (
    characterId: string,
    treeId: string,
    nodeId: string,
    recordsBranchStats: boolean,
  ) => void;

  // ── 置き攻め木（1キャラにつき複数持てる、コンボ木とは独立した森）─────────────
  // コンボ木のcreateComboTree/deleteComboTree/moveComboTree/renameComboTreeと
  // 同じ考え方。2026-10-09ユーザー要望：置き攻めをキャラクター横断の共有ライブラリとして
  // 木構造で管理し、コンボごとに再登録しなくて済むようにする
  createOkizemeTree: (characterId: string, label: string) => string;
  deleteOkizemeTree: (characterId: string, treeId: string) => void;
  moveOkizemeTree: (characterId: string, treeId: string, direction: 'up' | 'down') => void;
  renameOkizemeTree: (characterId: string, treeId: string, label: string) => void;

  addOkizemeChildNode: (
    characterId: string,
    treeId: string,
    parentId: string,
    label: string,
  ) => string;

  deleteOkizemeNode: (characterId: string, treeId: string, nodeId: string) => void;

  moveOkizemeNode: (
    characterId: string,
    treeId: string,
    nodeId: string,
    targetParentId: string,
    toIndex?: number,
  ) => void;

  updateOkizemeNodeLabel: (characterId: string, treeId: string, nodeId: string, label: string) => void;
  updateOkizemeNodeSpecialNote: (
    characterId: string,
    treeId: string,
    nodeId: string,
    specialNote: string,
  ) => void;
  updateOkizemeNodeStats: (
    characterId: string,
    treeId: string,
    nodeId: string,
    stats: OkizemeStats,
  ) => void;

  // ──「枝を選んでまとめてコピー」機能 ─────────────────────────────────
  // コピーモード: あるノード（起点）を選び、そこから続く枝（子孫ごと）を
  // 好きな数だけクリックして選び、まとめてクリップボードにコピーする。
  // 起点の外側のノードは選択対象にしない（UI側で候補を起点の子孫に絞る）。
  copyModeAnchorId: string | null;
  copySelectedIds: string[];
  startCopyMode: (nodeId: string) => void;
  toggleCopySelection: (nodeId: string) => void;
  cancelCopyMode: () => void;
  /** 選択中の枝をクリップボードに複製して確定し、コピーモードを終了する */
  confirmCopy: (characterId: string) => void;

  /** コピー確定済みの枝（複数可）。貼り付けのたびに新しいIDで複製するので、
   * 何度でも別の場所へ貼り付けられる */
  clipboard: MoveNode[] | null;
  clearClipboard: () => void;
  pasteClipboard: (characterId: string, treeId: string, targetNodeId: string) => void;
  /**
   * グループ画面から「グループ全体をコピー」する専用の入り口。通常のコピーモード
   * （startCopyMode→枝を手動選択→confirmCopy）を経由せず、occurrenceRootNodeId
   * （その出現箇所の先頭ノード）から同じgroupIdを持つ子孫だけをすべて（分岐も含めて）
   * 即座にクリップボードへ入れる。2026-08-28ユーザー要望：グループ画面のコピーは
   * 範囲を選ばせず、常にグループ全体をコピーできるようにする
   */
  copyGroupToClipboard: (characterId: string, occurrenceRootNodeId: string) => void;

  /**
   * グループ画面で、複数の既存グループ（の特定の出現箇所）を選んで1つの新しいグループに
   * 統合するための選択状態。occurrenceRootNodeId（各出現箇所の先頭ノードid）の集合
   * （2026-11-05ユーザー要望：SA1/SA2/SA3のように別々に作った複数のグループを、
   * 1つの折りたたみピルとして呼び出せるようにしたい）
   */
  groupMergeSelectedIds: string[];
  toggleGroupMergeSelection: (occurrenceRootNodeId: string) => void;
  clearGroupMergeSelection: () => void;
  /**
   * groupMergeSelectedIdsで選んだ各出現箇所の内容（分岐を含む）を複製し、すべて新しい
   * 1つのgroupIdへ付け替えた上で、束ねるための仮の分岐点ノード（技名は新グループ名
   * そのもの。技データには存在しない名前のため、ダメージ等の自動計算には影響しない）の
   * 子として組み立て、クリップボードへ入れる。元の各グループは一切変更しない（非破壊）。
   * isReusable=falseなら、作成したグループにisTemporary: trueを付ける（グループタブの
   * 一覧には出てこなくなるが、木の中での折りたたみピル表示自体は通常通り機能する）。
   * 呼び出し側は、サイドドロワーに現れるクリップボードをコンボ画面でドラッグ＆ドロップして
   * 挿入する（2026-11-05ユーザー要望）
   */
  confirmGroupMerge: (characterId: string, name: string, isReusable: boolean) => void;

  // ──「共通区間を名前付きグループとして折りたたむ」機能 ────────────────────
  // グループ化モード: 1つ以上の「枝」（あるノードを起点に、そこから続く一本道＝分岐なしの
  // 区間）をまとめて選び、まとめて同じ名前を付ける。名前を付けた区間は木の表示上、
  // 枝ごとに1個のノードへ折りたためる（表示側の変換は src/lib/tree/groupView.ts）。
  // 起点自身は常に区間に含まれる。
  //
  // groupModeActive: グループ化モード中かどうか（次の枝の起点待ちの間もtrueのまま）
  // groupModeAnchorId/groupSelectedIds: 「今まさに範囲を選んでいる枝」の起点と選択範囲。
  //   起点がnullなのはactive中は「次の枝の起点待ち」を意味する
  // groupModeRuns: 「＋この枝を追加」で確定済みの枝のリスト（起点＋選択範囲のペア）
  groupModeActive: boolean;
  groupModeAnchorId: string | null;
  groupSelectedIds: string[];
  groupModeRuns: { anchorId: string; selectedIds: string[] }[];
  startGroupMode: (nodeId: string) => void;
  /** 次の枝の起点を選ぶ（groupModeRunsはそのまま、今の枝の選択だけリセットする） */
  setGroupModeAnchor: (nodeId: string) => void;
  /** 選択区間（起点は含まない、起点直下からの連続ノード列）を丸ごと置き換える。
   * 一本道のどこまでを含めるかの妥当性はUI側（起点からの一本道）で判断する */
  setGroupSelectedIds: (nodeIds: string[]) => void;
  /** 今編集中の枝をgroupModeRunsへ積み、次の枝の起点待ちに戻す */
  addGroupModeRun: () => void;
  /** 確定済みの枝を1つ取り除く（誤操作の訂正用） */
  removeGroupModeRun: (index: number) => void;
  cancelGroupMode: () => void;
  /** 確定済みの枝＋今編集中の枝、すべてに名前を付けて確定する。同名の既存グループがあれば使い回す */
  confirmGroupSelection: (characterId: string, name: string) => void;
  /** 指定ノードを含む「同じgroupIdが連続する区間」全体のグループ化を解除する */
  ungroupNode: (characterId: string, treeId: string, nodeId: string) => void;
  /**
   * 指定ノードと、その同じgroupIdを持つ子孫だけをグループから切り離す（祖先は解除しない）。
   * addChildNodeが親のgroupIdを新しい子へ自動継承するため、意図しない枝までグループに
   * 取り込まれてしまった場合に、その枝だけを外すための操作
   */
  detachNodeFromGroup: (characterId: string, treeId: string, nodeId: string) => void;
  /** 名前付きグループの名前を変更する（groupIdは変えないため、全出現箇所に一括で反映される） */
  renameComboGroup: (characterId: string, groupId: string, name: string) => void;
  /**
   * 名前付きグループの「用途」を設定・変更する（空文字なら解除）。グループ表示モードで、
   * 同じ用途文字列を持つグループは縦に積まず1つの横並びブロックにまとめて表示される
   * （2026-10-14ユーザー要望）
   */
  setComboGroupPurpose: (characterId: string, groupId: string, purpose: string) => void;

  /** 折りたたまれた区間のうち、展開表示中のものの先頭ノードIDの一覧（出現箇所ごとに独立） */
  expandedGroupIds: string[];
  toggleGroupExpanded: (pillId: string) => void;
  /** 全グループを畳んだ状態に戻す（キャラクター切り替え時に前のキャラの展開状態が
   * 引き継がれてしまうのを防ぐ用途。expandedGroupIdsはキャラクターをまたぐ共通stateのため） */
  collapseAllGroups: () => void;

  // ── 置き攻め木の名前付きグループ（コンボ側と同じ機能のOkizemeNode向け並行実装。
  //    groupModeActive等の選択state・6つの操作アクション・expandedGroupIdsはコンボ側と
  //    共用する（ノードIDのリスト操作だけで木の種類に依存しないため。一度に片方の木しか
  //    グループ化できない前提とも自然に合う）。実際に木を読み書きする以下の5つだけ、
  //    OkizemeNode向けに新設する（2026-10-13ユーザー要望） ──
  /** 確定済みの枝＋今編集中の枝、すべてに名前を付けて確定する。同名の既存グループがあれば使い回す */
  confirmOkizemeGroupSelection: (characterId: string, name: string) => void;
  /** 指定ノードを含む「同じgroupIdが連続する区間」全体のグループ化を解除する */
  ungroupOkizemeNode: (characterId: string, treeId: string, nodeId: string) => void;
  /** 指定ノードと、その同じgroupIdを持つ子孫だけをグループから切り離す（祖先は解除しない） */
  detachOkizemeNodeFromGroup: (characterId: string, treeId: string, nodeId: string) => void;
  /** 名前付きグループの名前を変更する（groupIdは変えないため、全出現箇所に一括で反映される） */
  renameOkizemeGroup: (characterId: string, groupId: string, name: string) => void;
  /** 折りたたまれた区間の展開/折りたたみを切り替える。置き攻め木には個別ノードの折りたたみ
   * （collapsedNodeIds）が無いため、combo側のtoggleGroupExpandedと違い単純なon/offだけでよい */
  toggleOkizemeGroupExpanded: (pillId: string) => void;

  // ──「一致箇所への一括反映」機能 ────────────────────────────────
  // パターン選択モード: グループ化モードと同じ操作感で、起点から続く分岐のない一本道を
  // 選んで確定する。確定すると、キャラの全ての木から技名・呼び名が完全一致する一本道を
  // 検索し、一覧（matchedAnchorIds）を表示する。一致箇所の1つを選んで普通に編集した後、
  // 「他にも反映」を押すと、編集前後の差分（境界内の内容変更＋末尾への追加）が
  // 他の一致箇所にも複製される（マッチ判定・境界の考え方は src/utils/chainMatch.ts 参照）。
  matchModeAnchorId: string | null;
  matchSelectedIds: string[];
  startMatchMode: (nodeId: string) => void;
  setMatchSelectedIds: (nodeIds: string[]) => void;
  cancelMatchMode: () => void;

  /** 一致箇所の起点ノードID一覧（元の選択自身も含む）。nullなら検索前 */
  matchedAnchorIds: string[] | null;
  /** 検索時のパターンの長さ（一本道のノード数）。反映時の境界判定に使う */
  matchChainLength: number;
  /** 選択範囲で一致検索を実行し、matchedAnchorIdsを確定してパターン選択モードを終了する。
   * includeAttributesをtrueにすると、属性（カウンター/ガード/空振り等）も完全一致条件に加える */
  confirmMatchSearch: (characterId: string, includeAttributes: boolean) => void;
  /** 一致箇所の一覧を破棄して機能全体を終了する */
  clearMatchResults: () => void;
  /**
   * 名前付きグループの内容を編集して他の出現箇所へ一括反映するための入り口。グループ画面
   * (treeViewMode==='group')のヘッダーから呼ぶ想定。occurrenceRootNodeId（そのグループの
   * 出現箇所の先頭ノード）から、groupIdが連続する一本道をできる限り辿ってパターンとし、
   * confirmMatchSearchと同じ要領で他の出現箇所を検索した上で、そのノード自体を
   * startEditingMatchした状態（編集前スナップショット付き）まで一気に進める。
   * これにより「グループ画面→この技を編集して一括反映→自由に技を付け足す→他の一致箇所に反映」
   * という一連の流れを1クリックで開始できる（2026-08-28ユーザー要望）
   */
  startGroupSync: (characterId: string, occurrenceRootNodeId: string) => void;

  /** 一致箇所の一覧から選んで編集を始めた瞬間のディープコピー（変更前プレビュー・差分計算用） */
  matchEditBeforeSnapshot: MoveNode | null;
  /** 一致箇所の一覧からノードを選ぶ（選択状態にし、編集前スナップショットを取る） */
  startEditingMatch: (nodeId: string) => void;
  /** 選択中ノードの編集前後の差分を、他の一致箇所すべてに反映する。完了後は一覧ごと終了する */
  propagateMatchChanges: (characterId: string) => void;

  // ── 一致箇所を丸ごと置換 ──────────────────────────────────────────────
  // matchedAnchorIdsが確定している間、置換後にしたい内容の起点ノードを選んで
  // startReplaceSelectionを呼ぶと、一本道クリック選択モードになる（matchModeAnchorIdと同じ操作感）。
  // confirmReplaceSelectionで確定した内容(replacementChainIds)を、propagateReplaceChangesで
  // 置換元以外の一致箇所すべてに複製する。各箇所が元々持っていた「置換範囲より下の続き」は保持する。
  replaceModeAnchorId: string | null;
  replaceSelectedIds: string[];
  startReplaceSelection: (nodeId: string) => void;
  setReplaceSelectedIds: (nodeIds: string[]) => void;
  cancelReplaceSelection: () => void;

  /** 選択範囲を置換内容として確定する（検索はせず、選択モードを終了するだけ） */
  confirmReplaceSelection: () => void;
  /** 確定済みの置換内容の起点ノードID一覧。nullなら未確定 */
  replacementChainIds: string[] | null;
  /** replacementChainIdsの内容を、matchedAnchorIdsのうち置換元以外の全箇所に複製する。
   * 完了後は一致箇所の一覧ごと終了する */
  propagateReplaceChanges: (characterId: string) => void;
};

// ── ストア本体 ─────────────────────────────────────────────────────────────

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      user: null,

      setUser: (user) => {
        const nickname = (user?.user_metadata?.nickname as string) ?? '';
        set({ user, nickname });
      },

      isGuest: false,

      enterGuestMode: () => {
        // ログイン/ログアウトを繰り返しても前回選んでいたキャラクターの画面へ
        // 直行してしまわないよう、画面遷移状態も必ずリセットする
        // （2026-08-31ユーザー指摘：ログイン時にキャラ選択画面へ必ず戻ってほしい）
        set({
          isGuest: true,
          user: null,
          nickname: 'ゲスト',
          selectedCharacterId: null,
          selectedNodeId: null,
          moveStatsCharacterId: null,
        });
      },

      logout: async () => {
        if (get().isGuest) {
          set({
            isGuest: false,
            user: null,
            nickname: '',
            selectedCharacterId: null,
            selectedNodeId: null,
            moveStatsCharacterId: null,
          });
          return;
        }
        set({ selectedCharacterId: null, selectedNodeId: null, moveStatsCharacterId: null });
        await supabase.auth.signOut();
      },

      nickname: '',

      setNickname: async (nickname) => {
        if (get().isGuest) {
          set({ nickname });
          return;
        }

        const { error } = await supabase.auth.updateUser({
          data: { nickname },
        });

        if (error) {
          console.error('ニックネームの更新に失敗しました:', error.message);
          throw error;
        }

        set({ nickname });
      },

      theme: 'dark',

      toggleTheme: () => {
        set((state) => ({
          theme: state.theme === 'dark' ? 'light' : 'dark',
        }));
      },

      commandDisplayMode: false,

      toggleCommandDisplayMode: () => {
        set((state) => ({ commandDisplayMode: !state.commandDisplayMode }));
      },

      isPatchNotesModalOpen: false,
      selectedPatchNoteDate: null,

      openPatchNotesModal: (date) => {
        set({
          isPatchNotesModalOpen: true,
          selectedPatchNoteDate: date ?? null,
        });
      },

      closePatchNotesModal: () => {
        set({ isPatchNotesModalOpen: false });
      },

      setSelectedPatchNoteDate: (date) => {
        set({ selectedPatchNoteDate: date });
      },

      // ──── キャラクター選択 ────────────────────────────────────────────

      characters: [...createInitialCharacterRoster(), createTutorialCharacter()],
      selectedCharacterId: null,

      selectCharacter: (characterId) => {
        set({ selectedCharacterId: characterId });
      },

      goToCharacterSelect: () => {
        set({ selectedCharacterId: null, selectedNodeId: null, moveStatsCharacterId: null });
      },

      hasSeenTutorialIntro: false,

      markTutorialIntroSeen: () => {
        if (get().isGuest) {
          markGuestTutorialSeen();
          return;
        }
        set({ hasSeenTutorialIntro: true });
      },

      resetTutorial: () => {
        if (get().isGuest) {
          clearGuestTutorialSeen();
        }
        set((state) => ({
          hasSeenTutorialIntro: state.isGuest ? state.hasSeenTutorialIntro : false,
          characters: state.characters.map((character) =>
            character.id === TUTORIAL_CHARACTER_ID ? createTutorialCharacter() : character,
          ),
        }));
      },

      restoreCharacters: (imported) => {
        set((state) => ({
          characters: state.characters.map((current) => {
            const match = imported.find((item) => item.id === current.id);
            return match ? normalizeImportedCharacter(match, current) : current;
          }),
        }));
      },

      // ──── 技データ編集画面 ───────────────────────────────────────────

      moveStatsCharacterId: null,

      openMoveStatsEditor: (characterId) => {
        set({ moveStatsCharacterId: characterId });
      },

      closeMoveStatsEditor: () => {
        set({ moveStatsCharacterId: null });
      },

      moveStatsDatabase: MOVE_STATS_SEED,

      setMoveStats: (characterId, moveName, stats) => {
        set((state) => ({
          moveStatsDatabase: {
            ...state.moveStatsDatabase,
            [characterId]: {
              ...state.moveStatsDatabase[characterId],
              [moveName]: stats,
            },
          },
        }));
      },

      restoreMoveStatsDatabase: (imported) => {
        set({ moveStatsDatabase: normalizeMoveStatsDatabase(imported) });
      },

      // ──── 技マスタ ───────────────────────────────────────────────────

      addMoveDefinition: (characterId, category, name, shortName) => {
        const newMove: MoveDefinition = {
          id: makeId(),
          name: name.trim() || '（技名未設定）',
          category,
          shortName: shortName?.trim() || undefined,
        };

        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: [...character.moveList, newMove],
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));

        return newMove.id;
      },

      deleteMoveDefinition: (characterId, moveId) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.filter((move) => move.id !== moveId),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      renameMoveDefinition: (characterId, moveId, name) => {
        set((state) => ({
          characters: state.characters.map((character) => {
            if (character.id !== characterId) return character;

            const target = character.moveList.find((move) => move.id === moveId);
            if (!target) return character;

            const oldName = target.name;
            if (!oldName || oldName === name) {
              return {
                ...character,
                moveList: character.moveList.map((move) =>
                  move.id === moveId ? { ...move, name } : move,
                ),
                updatedAt: new Date().toISOString(),
              };
            }

            return {
              ...character,
              moveList: character.moveList.map((move) => {
                if (move.id === moveId) return { ...move, name };
                if (move.requiredPrecedingMoveName === oldName) {
                  return { ...move, requiredPrecedingMoveName: name };
                }
                return move;
              }),
              comboTrees: character.comboTrees.map((tree) => ({
                ...tree,
                root: renameMoveNameInTree(tree.root, oldName, name),
              })),
              updatedAt: new Date().toISOString(),
            };
          }),
        }));
      },

      setMoveDefinitionShortName: (characterId, moveId, shortName) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId
                      ? { ...move, shortName: shortName.trim() || undefined }
                      : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionHasSpecialVariant: (characterId, moveId, hasSpecialVariant) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId ? { ...move, hasSpecialVariant } : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionFinishesComboOnSelect: (characterId, moveId, finishesComboOnSelect) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId ? { ...move, finishesComboOnSelect } : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionStrengthMode: (characterId, moveId, strengthMode) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId ? { ...move, strengthMode } : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionRequiredPrecedingMoveStrength: (characterId, moveId, requiredPrecedingMoveStrength) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId ? { ...move, requiredPrecedingMoveStrength } : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionExcludesPrecedingMoveFromDamage: (
        characterId,
        moveId,
        excludesPrecedingMoveFromDamage,
      ) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId
                      ? { ...move, excludesPrecedingMoveFromDamage: excludesPrecedingMoveFromDamage || undefined }
                      : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionFixedStrength: (characterId, moveId, fixedStrength) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId ? { ...move, fixedStrength } : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionRequiredPrecedingMoveName: (characterId, moveId, requiredPrecedingMoveName) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId
                      ? { ...move, requiredPrecedingMoveName: requiredPrecedingMoveName || undefined }
                      : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionCommand: (characterId, moveId, command) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId ? { ...move, command } : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionSpecialVariantOptions: (characterId, moveId, options) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) =>
                    move.id === moveId
                      ? { ...move, specialVariantOptions: options.length > 0 ? options : undefined }
                      : move,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionSpecialVariantsForStrength: (characterId, moveId, strength, options) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) => {
                    if (move.id !== moveId) return move;

                    const nextByStrength = { ...move.specialVariantsByStrength };
                    if (options.length > 0) {
                      nextByStrength[strength] = options;
                    } else {
                      delete nextByStrength[strength];
                    }

                    return {
                      ...move,
                      specialVariantsByStrength:
                        Object.keys(nextByStrength).length > 0 ? nextByStrength : undefined,
                    };
                  }),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      setMoveDefinitionSpecialVariantButtonStrength: (characterId, moveId, variant, buttonStrength) => {
        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  moveList: character.moveList.map((move) => {
                    if (move.id !== moveId) return move;

                    const nextOverrides = { ...move.specialVariantButtonStrengths };
                    if (buttonStrength) {
                      nextOverrides[variant] = buttonStrength;
                    } else {
                      delete nextOverrides[variant];
                    }

                    return {
                      ...move,
                      specialVariantButtonStrengths:
                        Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
                    };
                  }),
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));
      },

      // ──── コンボ木 ───────────────────────────────────────────────────

      createComboTree: (characterId, label, attributes = [], displayName, starterMoveOptions) => {
        const { nickname } = get();
        const trimmedLabel = label.trim() || '無題の木';
        const root = makeMoveNode(trimmedLabel, attributes, nickname, displayName);
        const validStarterMoveOptions = (starterMoveOptions ?? [])
          .map((chain) => chain.map((name) => name.trim()).filter((name) => name.length > 0))
          .filter((chain) => chain.length > 0);

        const newTree: ComboTree = {
          id: makeId(),
          label: trimmedLabel,
          root:
            validStarterMoveOptions.length > 0
              ? { ...root, moveName: GENERIC_STARTER_PLACEHOLDER_NAME, startingMoveOptions: validStarterMoveOptions }
              : root,
        };

        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  comboTrees: [...character.comboTrees, newTree],
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));

        return newTree.id;
      },

      deleteComboTree: (characterId, treeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const deletedTree = character?.comboTrees.find((tree) => tree.id === treeId) ?? null;
          const selectedNodeBelongsToDeletedTree =
            deletedTree !== null &&
            findNodeInComboTrees([deletedTree], state.selectedNodeId) !== null;

          return {
            characters: state.characters.map((character) =>
              character.id === characterId
                ? {
                    ...character,
                    comboTrees: character.comboTrees.filter((tree) => tree.id !== treeId),
                    updatedAt: new Date().toISOString(),
                  }
                : character,
            ),
            selectedNodeId: selectedNodeBelongsToDeletedTree ? null : state.selectedNodeId,
          };
        });
      },

      moveComboTree: (characterId, treeId, direction) => {
        set((state) => ({
          characters: state.characters.map((character) => {
            if (character.id !== characterId) return character;

            const index = character.comboTrees.findIndex((tree) => tree.id === treeId);
            const targetIndex = direction === 'up' ? index - 1 : index + 1;
            if (index === -1 || targetIndex < 0 || targetIndex >= character.comboTrees.length) {
              return character;
            }

            const comboTrees = [...character.comboTrees];
            [comboTrees[index], comboTrees[targetIndex]] = [comboTrees[targetIndex], comboTrees[index]];

            return { ...character, comboTrees, updatedAt: new Date().toISOString() };
          }),
        }));
      },

      renameComboTree: (characterId, treeId, label) => {
        const trimmedLabel = label.trim() || '無題の木';

        set((state) => ({
          characters: state.characters.map((character) => {
            if (character.id !== characterId) return character;

            return {
              ...character,
              updatedAt: new Date().toISOString(),
              comboTrees: character.comboTrees.map((tree) => {
                if (tree.id !== treeId) return tree;

                // 汎用コンボのrootは「複数の候補技のどれかが入る空欄」という位置づけのため、
                // ラベル(見出し)の内容に関わらず、rootの表示名は常にプレースホルダ文字列に
                // 固定する（特定の技名を名乗るのは不自然、というユーザー指摘。既存の
                // 汎用コンボ木がこのプレースホルダに未移行でも、ラベルを変更すればここで
                // 自動的に補正される）。通常の木のrootは実技の参照名（ダメージ計算に使う）
                // なので、ここでは変更しない
                const isGenericRoot = (tree.root.startingMoveOptions?.length ?? 0) > 0;

                return {
                  ...tree,
                  label: trimmedLabel,
                  root: isGenericRoot
                    ? { ...tree.root, moveName: GENERIC_STARTER_PLACEHOLDER_NAME }
                    : tree.root,
                };
              }),
            };
          }),
        }));
      },

      setComboTreeStarterMoveOptions: (characterId, treeId, starterMoveOptions) => {
        const validOptions = starterMoveOptions
          .map((chain) => chain.map((name) => name.trim()).filter((name) => name.length > 0))
          .filter((chain) => chain.length > 0);

        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.comboTrees.find((item) => item.id === treeId);
          const wasGeneric = (tree?.root.startingMoveOptions?.length ?? 0) > 0;
          const isGeneric = validOptions.length > 0;

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) => ({
              ...root,
              startingMoveOptions: isGeneric ? validOptions : undefined,
              // 通常⇄汎用の切り替わりでrootの表示名を追従させる。汎用になった直後は
              // プレースホルダ名「（始動技）」、通常へ戻る時は今のラベルを実技名代わりに
              // 差し替える（通常の木の新規作成時にラベルをそのまま技名にするのと同じ考え方）
              moveName:
                isGeneric && !wasGeneric
                  ? GENERIC_STARTER_PLACEHOLDER_NAME
                  : !isGeneric && wasGeneric && tree
                    ? tree.label
                    : root.moveName,
            })),
          };
        });
      },

      // ──── ノード（技）操作 ────────────────────────────────────────────

      selectedNodeId: null,

      selectNode: (nodeId) => {
        set({ selectedNodeId: nodeId });
      },

      collapsedNodeIds: [],

      toggleNodeExpanded: (nodeId) => {
        set((state) => ({
          collapsedNodeIds: state.collapsedNodeIds.includes(nodeId)
            ? state.collapsedNodeIds.filter((id) => id !== nodeId)
            : [...state.collapsedNodeIds, nodeId],
        }));
      },

      addChildNode: (characterId, treeId, parentId, moveName, attributes = [], displayName) => {
        const { nickname } = get();
        const newNode = makeMoveNode(moveName, attributes, nickname, displayName);

        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const isRushIneligible = isRushIneligibleMove(moveName, character?.moveList ?? []);

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
              mapMoveNode(root, parentId, (node) => {
                // 親が「キャンセルラッシュ」「生ラッシュ」なら、続く技にもラッシュの枠線・接続線色を
                // 自動的に付与する。必殺技・SA(CA含む)はラッシュ属性を持てない仕様のため対象外にする
                // （2026-08-30ユーザー要望）
                const inheritsRush =
                  RUSH_HIGHLIGHT_MOVE_NAMES.includes(node.moveName) &&
                  !isRushIneligible &&
                  !newNode.attributes.some((attribute) => attribute.type === 'rush');

                const childNode: MoveNode = {
                  ...newNode,
                  // 親が名前付きグループに属していれば、新しい子もそのグループの続きとして
                  // 自動的に同じgroupIdを引き継ぐ（グループ区間は「同じgroupIdの連続」で
                  // 定義されるため、末尾に技を付け足す操作は自然にグループを延長する。
                  // 2026-08-28ユーザー要望：グループ画面で自由に技を付け足せるようにするため）
                  groupId: node.groupId,
                  attributes: inheritsRush
                    ? [...newNode.attributes, { type: 'rush' }]
                    : newNode.attributes,
                };

                return { ...node, children: [...node.children, childNode] };
              }),
            ),
          };
        });

        return newNode.id;
      },

      deleteNode: (characterId, treeId, nodeId) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            root.id === nodeId ? root : removeMoveNode(root, nodeId),
          ),
          selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
        }));
      },

      moveNode: (characterId, treeId, nodeId, targetParentId, toIndex) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.comboTrees.find((item) => item.id === treeId);
          if (!tree) return state;
          if (tree.root.id === nodeId) return state; // rootは動かせない

          const draggedNode = findNode(tree.root, nodeId);
          if (!draggedNode) return state;

          const isCyclic = (node: MoveNode): boolean => {
            if (node.id === targetParentId) return true;
            return node.children.some(isCyclic);
          };
          if (isCyclic(draggedNode)) return state;

          const targetParent = findNode(tree.root, targetParentId);
          if (!targetParent) return state;

          const draggedParentInfo = findMoveNodeParent(tree.root, nodeId);
          const isSameParent = draggedParentInfo?.parent.id === targetParentId;
          const oldIndex = draggedParentInfo?.index ?? -1;

          let nextRoot = removeMoveNode(tree.root, nodeId);

          nextRoot = mapMoveNode(nextRoot, targetParentId, (node) => {
            const children = [...node.children];

            if (toIndex !== undefined) {
              let insertIndex = toIndex;
              if (isSameParent && oldIndex !== -1 && oldIndex < insertIndex) {
                insertIndex -= 1;
              }
              children.splice(insertIndex, 0, draggedNode);
            } else {
              children.push(draggedNode);
            }

            return { ...node, children };
          });

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, () => nextRoot),
          };
        });
      },

      updateNodeMoveName: (characterId, treeId, nodeId, moveName, displayName) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({
              ...node,
              moveName,
              displayName: displayName?.trim() || undefined,
            })),
          ),
        }));
      },

      updateNodeSpecialNote: (characterId, treeId, nodeId, specialNote) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({ ...node, specialNote })),
          ),
        }));
      },

      setNodeAttributes: (characterId, treeId, nodeId, attributes) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.comboTrees.find((item) => item.id === treeId);
          const node = tree ? findNode(tree.root, nodeId) : null;
          // 必殺技・SA(CA含む)はラッシュ属性を持てない仕様のため、手動での属性編集でも一律で弾く
          // （addChildNodeの自動継承と合わせて、この制約が常に成り立つようにする。
          // 2026-08-30ユーザー要望）
          const nextAttributes =
            node && isRushIneligibleMove(node.moveName, character?.moveList ?? [])
              ? attributes.filter((attribute) => attribute.type !== 'rush')
              : attributes;

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
              mapMoveNode(root, nodeId, (n) => ({ ...n, attributes: nextAttributes })),
            ),
          };
        });
      },

      setNodeBranchStats: (characterId, treeId, nodeId, branchStats) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({ ...node, branchStats })),
          ),
        }));
      },

      setNodeUsesOD: (characterId, treeId, nodeId, usesOD) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({ ...node, usesOD: usesOD ? true : undefined })),
          ),
        }));
      },

      setNodeResolvedBundledMoveName: (characterId, treeId, nodeId, resolvedBundledMoveName) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({
              ...node,
              resolvedBundledMoveName: resolvedBundledMoveName ?? undefined,
            })),
          ),
        }));
      },

      setNodeBundleNote: (characterId, treeId, nodeId, bundleNote) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({
              ...node,
              bundleNote: bundleNote ?? undefined,
            })),
          ),
        }));
      },

      setNodeHitIndices: (characterId, treeId, nodeId, hitIndices) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({
              ...node,
              hitIndices: hitIndices && hitIndices.length > 0 ? hitIndices : undefined,
            })),
          ),
        }));
      },

      setNodeRecordsBranchStats: (characterId, treeId, nodeId, recordsBranchStats) => {
        set((state) => ({
          characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
            mapMoveNode(root, nodeId, (node) => ({
              ...node,
              recordsBranchStats: recordsBranchStats ? true : undefined,
            })),
          ),
        }));
      },

      // ── 置き攻め木 ──────────────────────────────────────────────────

      createOkizemeTree: (characterId, label) => {
        const { nickname } = get();
        const trimmedLabel = label.trim() || '無題の木';
        const newTree: OkizemeTree = {
          id: makeId(),
          label: trimmedLabel,
          root: makeOkizemeNode(trimmedLabel, nickname),
        };

        set((state) => ({
          characters: state.characters.map((character) =>
            character.id === characterId
              ? {
                  ...character,
                  okizemeTrees: [...character.okizemeTrees, newTree],
                  updatedAt: new Date().toISOString(),
                }
              : character,
          ),
        }));

        return newTree.id;
      },

      deleteOkizemeTree: (characterId, treeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const deletedTree = character?.okizemeTrees.find((tree) => tree.id === treeId) ?? null;
          const selectedNodeBelongsToDeletedTree =
            deletedTree !== null &&
            state.selectedNodeId !== null &&
            findNode(deletedTree.root, state.selectedNodeId) !== null;

          return {
            characters: state.characters.map((item) =>
              item.id === characterId
                ? {
                    ...item,
                    okizemeTrees: item.okizemeTrees.filter((tree) => tree.id !== treeId),
                    updatedAt: new Date().toISOString(),
                  }
                : item,
            ),
            selectedNodeId: selectedNodeBelongsToDeletedTree ? null : state.selectedNodeId,
          };
        });
      },

      moveOkizemeTree: (characterId, treeId, direction) => {
        set((state) => ({
          characters: state.characters.map((character) => {
            if (character.id !== characterId) return character;

            const index = character.okizemeTrees.findIndex((tree) => tree.id === treeId);
            const targetIndex = direction === 'up' ? index - 1 : index + 1;
            if (index === -1 || targetIndex < 0 || targetIndex >= character.okizemeTrees.length) {
              return character;
            }

            const okizemeTrees = [...character.okizemeTrees];
            [okizemeTrees[index], okizemeTrees[targetIndex]] = [okizemeTrees[targetIndex], okizemeTrees[index]];

            return { ...character, okizemeTrees, updatedAt: new Date().toISOString() };
          }),
        }));
      },

      renameOkizemeTree: (characterId, treeId, label) => {
        const trimmedLabel = label.trim() || '無題の木';

        set((state) => ({
          characters: state.characters.map((character) => {
            if (character.id !== characterId) return character;

            return {
              ...character,
              updatedAt: new Date().toISOString(),
              okizemeTrees: character.okizemeTrees.map((tree) =>
                tree.id === treeId ? { ...tree, label: trimmedLabel } : tree,
              ),
            };
          }),
        }));
      },

      addOkizemeChildNode: (characterId, treeId, parentId, label) => {
        const { nickname } = get();
        const newNode = makeOkizemeNode(label, nickname);

        set((state) => ({
          characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, (root) =>
            mapOkizemeNode(root, parentId, (node) => {
              // 親がグループ化された枝の一員なら、新しく足す子も自動的に同じグループへ
              // 組み込む（combo側のaddChildNodeと同じ考え方。2026-10-13ユーザー要望）
              const childNode: OkizemeNode = { ...newNode, groupId: node.groupId };
              return { ...node, children: [...node.children, childNode] };
            }),
          ),
        }));

        return newNode.id;
      },

      deleteOkizemeNode: (characterId, treeId, nodeId) => {
        set((state) => ({
          characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, (root) =>
            root.id === nodeId ? root : removeOkizemeNode(root, nodeId),
          ),
          selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
        }));
      },

      moveOkizemeNode: (characterId, treeId, nodeId, targetParentId, toIndex) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.okizemeTrees.find((item) => item.id === treeId);
          if (!tree) return state;
          if (tree.root.id === nodeId) return state; // rootは動かせない

          const draggedNode = findNode(tree.root, nodeId);
          if (!draggedNode) return state;

          const isCyclic = (node: OkizemeNode): boolean => {
            if (node.id === targetParentId) return true;
            return node.children.some(isCyclic);
          };
          if (isCyclic(draggedNode)) return state;

          const targetParent = findNode(tree.root, targetParentId);
          if (!targetParent) return state;

          const draggedParentInfo = findOkizemeNodeParent(tree.root, nodeId);
          const isSameParent = draggedParentInfo?.parent.id === targetParentId;
          const oldIndex = draggedParentInfo?.index ?? -1;

          let nextRoot = removeOkizemeNode(tree.root, nodeId);

          nextRoot = mapOkizemeNode(nextRoot, targetParentId, (node) => {
            const children = [...node.children];

            if (toIndex !== undefined) {
              let insertIndex = toIndex;
              if (isSameParent && oldIndex !== -1 && oldIndex < insertIndex) {
                insertIndex -= 1;
              }
              children.splice(insertIndex, 0, draggedNode);
            } else {
              children.push(draggedNode);
            }

            return { ...node, children };
          });

          return {
            characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, () => nextRoot),
          };
        });
      },

      updateOkizemeNodeLabel: (characterId, treeId, nodeId, label) => {
        set((state) => ({
          characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, (root) =>
            mapOkizemeNode(root, nodeId, (node) => ({ ...node, label: label.trim() || '（名称未設定）' })),
          ),
        }));
      },

      updateOkizemeNodeSpecialNote: (characterId, treeId, nodeId, specialNote) => {
        set((state) => ({
          characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, (root) =>
            mapOkizemeNode(root, nodeId, (node) => ({ ...node, specialNote })),
          ),
        }));
      },

      updateOkizemeNodeStats: (characterId, treeId, nodeId, stats) => {
        set((state) => ({
          characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, (root) =>
            mapOkizemeNode(root, nodeId, (node) => ({ ...node, stats })),
          ),
        }));
      },

      // ──「枝を選んでまとめてコピー」機能 ────────────────────────────────

      copyModeAnchorId: null,
      copySelectedIds: [],

      startCopyMode: (nodeId) => {
        set({
          copyModeAnchorId: nodeId,
          copySelectedIds: [],
          selectedNodeId: null,
          groupModeActive: false,
          groupModeAnchorId: null,
          groupSelectedIds: [],
          groupModeRuns: [],
          matchModeAnchorId: null,
          matchSelectedIds: [],
          matchedAnchorIds: null,
          matchEditBeforeSnapshot: null,
          replaceModeAnchorId: null,
          replaceSelectedIds: [],
          replacementChainIds: null,
        });
      },

      toggleCopySelection: (nodeId) => {
        set((state) => ({
          copySelectedIds: state.copySelectedIds.includes(nodeId)
            ? state.copySelectedIds.filter((id) => id !== nodeId)
            : [...state.copySelectedIds, nodeId],
        }));
      },

      cancelCopyMode: () => {
        set({ copyModeAnchorId: null, copySelectedIds: [] });
      },

      confirmCopy: (characterId) => {
        set((state) => {
          const { copyModeAnchorId, copySelectedIds } = state;
          if (!copyModeAnchorId) {
            return { copyModeAnchorId: null, copySelectedIds: [] };
          }

          const character = state.characters.find((item) => item.id === characterId);
          const found = character ? findNodeInComboTrees(character.comboTrees, copyModeAnchorId) : null;
          if (!found) return { copyModeAnchorId: null, copySelectedIds: [] };

          // 起点が末端ノード（続く枝が無い）だと選べる候補が1つも無いため、何も選ばなくても
          // 起点自身をコピー対象にする（SideDrawerPanel側のisAnchorLeafと同じ考え方）
          if (copySelectedIds.length === 0) {
            if (found.node.children.length > 0) {
              return { copyModeAnchorId: null, copySelectedIds: [] };
            }
            return {
              clipboard: [found.node],
              copyModeAnchorId: null,
              copySelectedIds: [],
            };
          }

          const parentOf = buildParentMap(found.tree.root);
          const selectedSet = new Set(copySelectedIds);

          // 選択されたノードの祖先も選択されている場合、そのノードは祖先の複製に
          // まるごと含まれるため、独立した断片としては数えない（重複コピー防止）
          const hasSelectedAncestor = (id: string): boolean => {
            let cursor = parentOf.get(id);
            while (cursor) {
              if (selectedSet.has(cursor)) return true;
              cursor = parentOf.get(cursor);
            }
            return false;
          };

          const fragments = copySelectedIds
            .filter((id) => !hasSelectedAncestor(id))
            .map((id) => findNode(found.tree.root, id))
            .filter((node): node is MoveNode => node !== null);

          return {
            clipboard: fragments,
            copyModeAnchorId: null,
            copySelectedIds: [],
          };
        });
      },

      clipboard: null,

      clearClipboard: () => {
        set({ clipboard: null });
      },

      copyGroupToClipboard: (characterId, occurrenceRootNodeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          if (!character) return state;

          const found = findNodeInComboTrees(character.comboTrees, occurrenceRootNodeId);
          if (!found) return state;

          const groupId = found.node.groupId;
          if (!groupId) return state;

          // occurrenceRootNodeId以下、同じgroupIdを持つ子孫だけを（分岐も含めて）残す。
          // idはそのまま（元ノード参照）にしておき、実際の新規ID発行は他のコピーと同じく
          // pasteClipboard側のcloneWithFreshIdsに任せる
          const collectGroupSubtree = (node: MoveNode): MoveNode => ({
            ...node,
            children: node.children.filter((child) => child.groupId === groupId).map(collectGroupSubtree),
          });

          return { clipboard: [collectGroupSubtree(found.node)] };
        });
      },

      groupMergeSelectedIds: [],

      toggleGroupMergeSelection: (occurrenceRootNodeId) => {
        set((state) => ({
          groupMergeSelectedIds: state.groupMergeSelectedIds.includes(occurrenceRootNodeId)
            ? state.groupMergeSelectedIds.filter((id) => id !== occurrenceRootNodeId)
            : [...state.groupMergeSelectedIds, occurrenceRootNodeId],
        }));
      },

      clearGroupMergeSelection: () => {
        set({ groupMergeSelectedIds: [] });
      },

      confirmGroupMerge: (characterId, name, isReusable) => {
        set((state) => {
          const trimmedName = name.trim();
          const character = state.characters.find((item) => item.id === characterId);
          if (!character || !trimmedName || state.groupMergeSelectedIds.length === 0) {
            return { groupMergeSelectedIds: [] };
          }

          const newGroupId =
            character.namedComboGroups.find((group) => group.name === trimmedName)?.id ?? makeId();

          // 統合後のグループIDへ、部分木全体（分岐も含む）のgroupIdを一括で付け替える
          const retagGroupId = (node: MoveNode): MoveNode => ({
            ...node,
            groupId: newGroupId,
            children: node.children.map(retagGroupId),
          });

          const branches: MoveNode[] = [];
          state.groupMergeSelectedIds.forEach((occurrenceRootNodeId) => {
            const found = findNodeInComboTrees(character.comboTrees, occurrenceRootNodeId);
            if (!found) return;
            const groupId = found.node.groupId;
            if (!groupId) return;

            // copyGroupToClipboardと同じ考え方：出現箇所以下、同じgroupIdを持つ子孫だけを
            // （分岐も含めて）複製する
            const collectGroupSubtree = (node: MoveNode): MoveNode => ({
              ...node,
              children: node.children.filter((child) => child.groupId === groupId).map(collectGroupSubtree),
            });

            branches.push(retagGroupId(collectGroupSubtree(found.node)));
          });

          if (branches.length === 0) return { groupMergeSelectedIds: [] };

          // 束ねるための仮の分岐点ノード。技名は新グループ名そのものにしておく（技データには
          // 存在しない名前なので未登録技扱いになり、ダメージ等の自動計算には影響しない。折りたたみ
          // 表示中はどのみちグループ名で上書き表示される）
          const anchor: MoveNode = {
            ...makeMoveNode(trimmedName, [], state.nickname),
            groupId: newGroupId,
            children: branches,
          };

          const groupAlreadyExists = character.namedComboGroups.some((group) => group.id === newGroupId);
          const nextCharacters = groupAlreadyExists
            ? state.characters
            : state.characters.map((item) =>
                item.id === characterId
                  ? {
                      ...item,
                      namedComboGroups: [
                        ...item.namedComboGroups,
                        { id: newGroupId, name: trimmedName, isTemporary: isReusable ? undefined : true },
                      ],
                    }
                  : item,
              );

          return { characters: nextCharacters, clipboard: [anchor], groupMergeSelectedIds: [] };
        });
      },

      pasteClipboard: (characterId, treeId, targetNodeId) => {
        const { clipboard, nickname } = get();
        if (!clipboard || clipboard.length === 0) return;

        const cloneWithFreshIds = (node: MoveNode): MoveNode => ({
          ...node,
          id: makeId(),
          createdBy: nickname,
          createdAt: new Date().toISOString(),
          children: node.children.map(cloneWithFreshIds),
        });

        const pastedNodes = clipboard.map(cloneWithFreshIds);

        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, (root) =>
              mapMoveNode(root, targetNodeId, (node) => {
                // 貼り付け先が「キャンセルラッシュ」「生ラッシュ」なら、貼り付けた各断片の
                // 先頭ノードにもラッシュの枠線・接続線色を自動的に付与する（addChildNodeと
                // 同じ考え方。断片内部の孫以下のノードは元のコピー内容のまま変更しない。
                // 2026-08-30ユーザー要望）
                const inheritsRush = RUSH_HIGHLIGHT_MOVE_NAMES.includes(node.moveName);

                const childNodes = inheritsRush
                  ? pastedNodes.map((pastedNode) =>
                      isRushIneligibleMove(pastedNode.moveName, character?.moveList ?? []) ||
                      pastedNode.attributes.some((attribute) => attribute.type === 'rush')
                        ? pastedNode
                        : { ...pastedNode, attributes: [...pastedNode.attributes, { type: 'rush' as const }] },
                    )
                  : pastedNodes;

                return { ...node, children: [...node.children, ...childNodes] };
              }),
            ),
          };
        });
      },

      // ──「共通区間を名前付きグループとして折りたたむ」機能 ────────────────────

      groupModeActive: false,
      groupModeAnchorId: null,
      groupSelectedIds: [],
      groupModeRuns: [],

      startGroupMode: (nodeId) => {
        set({
          groupModeActive: true,
          groupModeAnchorId: nodeId,
          groupSelectedIds: [],
          groupModeRuns: [],
          selectedNodeId: null,
          copyModeAnchorId: null,
          copySelectedIds: [],
          matchModeAnchorId: null,
          matchSelectedIds: [],
          matchedAnchorIds: null,
          matchEditBeforeSnapshot: null,
          replaceModeAnchorId: null,
          replaceSelectedIds: [],
          replacementChainIds: null,
        });
      },

      setGroupModeAnchor: (nodeId) => {
        set({ groupModeAnchorId: nodeId, groupSelectedIds: [] });
      },

      setGroupSelectedIds: (nodeIds) => {
        set({ groupSelectedIds: nodeIds });
      },

      addGroupModeRun: () => {
        set((state) => {
          if (!state.groupModeAnchorId) return state;

          return {
            groupModeRuns: [
              ...state.groupModeRuns,
              { anchorId: state.groupModeAnchorId, selectedIds: state.groupSelectedIds },
            ],
            groupModeAnchorId: null,
            groupSelectedIds: [],
          };
        });
      },

      removeGroupModeRun: (index) => {
        set((state) => ({
          groupModeRuns: state.groupModeRuns.filter((_, i) => i !== index),
        }));
      },

      cancelGroupMode: () => {
        set({ groupModeActive: false, groupModeAnchorId: null, groupSelectedIds: [], groupModeRuns: [] });
      },

      confirmGroupSelection: (characterId, name) => {
        set((state) => {
          const { groupModeAnchorId, groupSelectedIds, groupModeRuns } = state;
          const trimmedName = name.trim();
          const resetState = {
            groupModeActive: false,
            groupModeAnchorId: null,
            groupSelectedIds: [],
            groupModeRuns: [],
            // グループ化の選択中に、途中にあった既存のピルを展開して通り抜けている
            // ことがあるため、確定時に一旦すべて畳んだ状態へ戻す
            expandedGroupIds: [],
          };

          // 今編集中の枝が残っていれば、確定済みの枝リストに含めてから一括で反映する
          const allRuns = groupModeAnchorId
            ? [...groupModeRuns, { anchorId: groupModeAnchorId, selectedIds: groupSelectedIds }]
            : groupModeRuns;

          if (allRuns.length === 0 || !trimmedName) return resetState;

          const character = state.characters.find((item) => item.id === characterId);
          if (!character) return resetState;

          const existingGroup = character.namedComboGroups.find((group) => group.name === trimmedName);
          const groupId = existingGroup?.id ?? makeId();

          // 枝ごとに別の木へ属していることもあるため、枝ごとに所属する木を探して反映する
          let nextCharacters = state.characters;
          for (const run of allRuns) {
            const found = findNodeInComboTrees(character.comboTrees, run.anchorId);
            if (!found) continue;

            const memberIds = [run.anchorId, ...run.selectedIds];
            nextCharacters = updateComboTreeRoot(nextCharacters, characterId, found.tree.id, (root) =>
              memberIds.reduce((r, id) => mapMoveNode(r, id, (node) => ({ ...node, groupId })), root),
            );
          }

          if (!existingGroup) {
            nextCharacters = nextCharacters.map((item) =>
              item.id === characterId
                ? { ...item, namedComboGroups: [...item.namedComboGroups, { id: groupId, name: trimmedName }] }
                : item,
            );
          }

          return { characters: nextCharacters, ...resetState };
        });
      },

      ungroupNode: (characterId, treeId, nodeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.comboTrees.find((item) => item.id === treeId);
          const node = tree ? findNode(tree.root, nodeId) : null;
          const groupId = node?.groupId;
          if (!tree || !groupId) return state;

          const parentOf = buildParentMap(tree.root);

          // nodeIdを含む「同じgroupIdが連続する区間」を上下に辿って特定する
          const memberIds = new Set<string>([nodeId]);

          let ancestorCursor = parentOf.get(nodeId);
          while (ancestorCursor) {
            const ancestorNode = findNode(tree.root, ancestorCursor);
            if (!ancestorNode || ancestorNode.groupId !== groupId) break;
            memberIds.add(ancestorNode.id);
            ancestorCursor = parentOf.get(ancestorCursor);
          }

          const collectDescendants = (current: MoveNode) => {
            current.children.forEach((child) => {
              if (child.groupId !== groupId) return;
              memberIds.add(child.id);
              collectDescendants(child);
            });
          };
          collectDescendants(node);

          const nextRoot = Array.from(memberIds).reduce(
            (root, id) => mapMoveNode(root, id, (n) => ({ ...n, groupId: undefined })),
            tree.root,
          );

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, () => nextRoot),
          };
        });
      },

      detachNodeFromGroup: (characterId, treeId, nodeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.comboTrees.find((item) => item.id === treeId);
          const node = tree ? findNode(tree.root, nodeId) : null;
          const groupId = node?.groupId;
          if (!tree || !node || !groupId) return state;

          // このノード自身と、同じgroupIdが連続する子孫だけを対象にする（祖先は辿らない）。
          // これにより「祖先はグループのまま、この枝だけを境界外に出す」が実現できる
          const memberIds = new Set<string>([nodeId]);

          const collectDescendants = (current: MoveNode) => {
            current.children.forEach((child) => {
              if (child.groupId !== groupId) return;
              memberIds.add(child.id);
              collectDescendants(child);
            });
          };
          collectDescendants(node);

          const nextRoot = Array.from(memberIds).reduce(
            (root, id) => mapMoveNode(root, id, (n) => ({ ...n, groupId: undefined })),
            tree.root,
          );

          return {
            characters: updateComboTreeRoot(state.characters, characterId, treeId, () => nextRoot),
          };
        });
      },

      renameComboGroup: (characterId, groupId, name) => {
        set((state) => {
          const trimmedName = name.trim();
          if (!trimmedName) return state;

          return {
            characters: state.characters.map((character) =>
              character.id === characterId
                ? {
                    ...character,
                    namedComboGroups: character.namedComboGroups.map((group) =>
                      group.id === groupId ? { ...group, name: trimmedName } : group,
                    ),
                  }
                : character,
            ),
          };
        });
      },

      setComboGroupPurpose: (characterId, groupId, purpose) => {
        set((state) => {
          const trimmedPurpose = purpose.trim();

          return {
            characters: state.characters.map((character) =>
              character.id === characterId
                ? {
                    ...character,
                    namedComboGroups: character.namedComboGroups.map((group) =>
                      group.id === groupId
                        ? { ...group, purpose: trimmedPurpose || undefined }
                        : group,
                    ),
                  }
                : character,
            ),
          };
        });
      },

      expandedGroupIds: [],

      collapseAllGroups: () => {
        set({ expandedGroupIds: [] });
      },

      toggleGroupExpanded: (pillId) => {
        set((state) => {
          const isExpanding = !state.expandedGroupIds.includes(pillId);
          const expandedGroupIds = isExpanding
            ? [...state.expandedGroupIds, pillId]
            : state.expandedGroupIds.filter((id) => id !== pillId);

          if (!isExpanding) return { expandedGroupIds };

          // 展開時は、区間内の実ノードが個別の折りたたみ状態のせいで一部隠れたまま
          // にならないよう、区間のメンバー全員を強制的に開いた状態にする
          let memberIds: string[] = [];
          for (const character of state.characters) {
            const found = findNodeInComboTrees(character.comboTrees, pillId);
            if (found?.node.groupId) {
              memberIds = collectGroupChain(found.node, found.node.groupId).memberIds;
              break;
            }
          }

          return {
            expandedGroupIds,
            collapsedNodeIds: state.collapsedNodeIds.filter((id) => !memberIds.includes(id)),
          };
        });
      },

      confirmOkizemeGroupSelection: (characterId, name) => {
        set((state) => {
          const { groupModeAnchorId, groupSelectedIds, groupModeRuns } = state;
          const trimmedName = name.trim();
          const resetState = {
            groupModeActive: false,
            groupModeAnchorId: null,
            groupSelectedIds: [],
            groupModeRuns: [],
            expandedGroupIds: [],
          };

          const allRuns = groupModeAnchorId
            ? [...groupModeRuns, { anchorId: groupModeAnchorId, selectedIds: groupSelectedIds }]
            : groupModeRuns;

          if (allRuns.length === 0 || !trimmedName) return resetState;

          const character = state.characters.find((item) => item.id === characterId);
          if (!character) return resetState;

          const existingGroup = character.namedOkizemeGroups.find((group) => group.name === trimmedName);
          const groupId = existingGroup?.id ?? makeId();

          // 枝ごとに別の木へ属していることもあるため、枝ごとに所属する木を探して反映する
          let nextCharacters = state.characters;
          for (const run of allRuns) {
            const found = findNodeInOkizemeTrees(character.okizemeTrees, run.anchorId);
            if (!found) continue;

            const memberIds = [run.anchorId, ...run.selectedIds];
            nextCharacters = updateOkizemeTreeRoot(nextCharacters, characterId, found.tree.id, (root) =>
              memberIds.reduce((r, id) => mapOkizemeNode(r, id, (node) => ({ ...node, groupId })), root),
            );
          }

          if (!existingGroup) {
            nextCharacters = nextCharacters.map((item) =>
              item.id === characterId
                ? { ...item, namedOkizemeGroups: [...item.namedOkizemeGroups, { id: groupId, name: trimmedName }] }
                : item,
            );
          }

          return { characters: nextCharacters, ...resetState };
        });
      },

      ungroupOkizemeNode: (characterId, treeId, nodeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.okizemeTrees.find((item) => item.id === treeId);
          const node = tree ? findNode(tree.root, nodeId) : null;
          const groupId = node?.groupId;
          if (!tree || !groupId) return state;

          const parentOf = buildParentMap(tree.root);

          // nodeIdを含む「同じgroupIdが連続する区間」を上下に辿って特定する
          const memberIds = new Set<string>([nodeId]);

          let ancestorCursor = parentOf.get(nodeId);
          while (ancestorCursor) {
            const ancestorNode = findNode(tree.root, ancestorCursor);
            if (!ancestorNode || ancestorNode.groupId !== groupId) break;
            memberIds.add(ancestorNode.id);
            ancestorCursor = parentOf.get(ancestorCursor);
          }

          const collectDescendants = (current: OkizemeNode) => {
            current.children.forEach((child) => {
              if (child.groupId !== groupId) return;
              memberIds.add(child.id);
              collectDescendants(child);
            });
          };
          collectDescendants(node);

          const nextRoot = Array.from(memberIds).reduce(
            (root, id) => mapOkizemeNode(root, id, (n) => ({ ...n, groupId: undefined })),
            tree.root,
          );

          return {
            characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, () => nextRoot),
          };
        });
      },

      detachOkizemeNodeFromGroup: (characterId, treeId, nodeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          const tree = character?.okizemeTrees.find((item) => item.id === treeId);
          const node = tree ? findNode(tree.root, nodeId) : null;
          const groupId = node?.groupId;
          if (!tree || !node || !groupId) return state;

          // このノード自身と、同じgroupIdが連続する子孫だけを対象にする（祖先は辿らない）
          const memberIds = new Set<string>([nodeId]);

          const collectDescendants = (current: OkizemeNode) => {
            current.children.forEach((child) => {
              if (child.groupId !== groupId) return;
              memberIds.add(child.id);
              collectDescendants(child);
            });
          };
          collectDescendants(node);

          const nextRoot = Array.from(memberIds).reduce(
            (root, id) => mapOkizemeNode(root, id, (n) => ({ ...n, groupId: undefined })),
            tree.root,
          );

          return {
            characters: updateOkizemeTreeRoot(state.characters, characterId, treeId, () => nextRoot),
          };
        });
      },

      renameOkizemeGroup: (characterId, groupId, name) => {
        set((state) => {
          const trimmedName = name.trim();
          if (!trimmedName) return state;

          return {
            characters: state.characters.map((character) =>
              character.id === characterId
                ? {
                    ...character,
                    namedOkizemeGroups: character.namedOkizemeGroups.map((group) =>
                      group.id === groupId ? { ...group, name: trimmedName } : group,
                    ),
                  }
                : character,
            ),
          };
        });
      },

      toggleOkizemeGroupExpanded: (pillId) => {
        set((state) => ({
          expandedGroupIds: state.expandedGroupIds.includes(pillId)
            ? state.expandedGroupIds.filter((id) => id !== pillId)
            : [...state.expandedGroupIds, pillId],
        }));
      },

      // ──「一致箇所への一括反映」機能 ────────────────────────────────

      matchModeAnchorId: null,
      matchSelectedIds: [],

      startMatchMode: (nodeId) => {
        set({
          matchModeAnchorId: nodeId,
          matchSelectedIds: [],
          matchedAnchorIds: null,
          matchEditBeforeSnapshot: null,
          matchChainLength: 0,
          selectedNodeId: null,
          copyModeAnchorId: null,
          copySelectedIds: [],
          groupModeActive: false,
          groupModeAnchorId: null,
          groupSelectedIds: [],
          groupModeRuns: [],
          replaceModeAnchorId: null,
          replaceSelectedIds: [],
          replacementChainIds: null,
        });
      },

      setMatchSelectedIds: (nodeIds) => {
        set({ matchSelectedIds: nodeIds });
      },

      cancelMatchMode: () => {
        set({
          matchModeAnchorId: null,
          matchSelectedIds: [],
          matchedAnchorIds: null,
          matchEditBeforeSnapshot: null,
          matchChainLength: 0,
          replaceModeAnchorId: null,
          replaceSelectedIds: [],
          replacementChainIds: null,
        });
      },

      matchedAnchorIds: null,
      matchChainLength: 0,

      confirmMatchSearch: (characterId, includeAttributes) => {
        set((state) => {
          const { matchModeAnchorId, matchSelectedIds } = state;
          if (!matchModeAnchorId) {
            return { matchModeAnchorId: null, matchSelectedIds: [] };
          }

          const character = state.characters.find((item) => item.id === characterId);
          if (!character) return { matchModeAnchorId: null, matchSelectedIds: [] };

          const patternIds = [matchModeAnchorId, ...matchSelectedIds];
          const patternChain = patternIds
            .map((id) => findNodeInComboTrees(character.comboTrees, id)?.node)
            .filter((node): node is MoveNode => node !== undefined);

          if (patternChain.length !== patternIds.length) {
            return { matchModeAnchorId: null, matchSelectedIds: [] };
          }

          const matches = findMatchingChains(character.comboTrees, patternChain, { includeAttributes });

          return {
            matchModeAnchorId: null,
            matchSelectedIds: [],
            matchedAnchorIds: matches,
            matchChainLength: patternChain.length,
          };
        });
      },

      clearMatchResults: () => {
        set({
          matchedAnchorIds: null,
          matchEditBeforeSnapshot: null,
          matchChainLength: 0,
          replaceModeAnchorId: null,
          replaceSelectedIds: [],
          replacementChainIds: null,
        });
      },

      startGroupSync: (characterId, occurrenceRootNodeId) => {
        set((state) => {
          const character = state.characters.find((item) => item.id === characterId);
          if (!character) return state;

          const found = findNodeInComboTrees(character.comboTrees, occurrenceRootNodeId);
          if (!found) return state;

          const groupId = found.node.groupId;
          if (!groupId) return state;

          // occurrenceRootNodeIdから、groupIdが連続する一本道（分岐や他グループへの
          // 切り替わりで止まる）をできる限り辿ってパターンにする
          const patternChain: MoveNode[] = [found.node];
          let cursor = found.node;
          while (cursor.children.length === 1 && cursor.children[0].groupId === groupId) {
            cursor = cursor.children[0];
            patternChain.push(cursor);
          }

          const matches = findMatchingChains(character.comboTrees, patternChain, {
            includeAttributes: false,
          });

          return {
            selectedNodeId: occurrenceRootNodeId,
            matchModeAnchorId: null,
            matchSelectedIds: [],
            matchedAnchorIds: matches,
            matchChainLength: patternChain.length,
            matchEditBeforeSnapshot: structuredClone(found.node),
          };
        });
      },

      matchEditBeforeSnapshot: null,

      startEditingMatch: (nodeId) => {
        set((state) => {
          let foundNode: MoveNode | null = null;
          for (const character of state.characters) {
            const found = findNodeInComboTrees(character.comboTrees, nodeId);
            if (found) {
              foundNode = found.node;
              break;
            }
          }

          return {
            selectedNodeId: nodeId,
            matchEditBeforeSnapshot: foundNode ? structuredClone(foundNode) : null,
          };
        });
      },

      propagateMatchChanges: (characterId) => {
        set((state) => {
          const { matchedAnchorIds, matchChainLength, matchEditBeforeSnapshot, selectedNodeId } = state;
          const resetState = {
            matchedAnchorIds: null,
            matchEditBeforeSnapshot: null,
            matchChainLength: 0,
          };

          if (!matchedAnchorIds || !matchEditBeforeSnapshot || !selectedNodeId) return resetState;

          const character = state.characters.find((item) => item.id === characterId);
          const sourceFound = character ? findNodeInComboTrees(character.comboTrees, selectedNodeId) : null;
          if (!sourceFound) return resetState;

          const beforeChain = collectChain(matchEditBeforeSnapshot, matchChainLength);
          const afterChain = collectChain(sourceFound.node, matchChainLength);
          if (!beforeChain || !afterChain) return resetState;

          // 境界内(0..N-1)で内容が変わった位置（branchStatsは常に対象外）
          const changedPositions = afterChain
            .map((node, index) => ({ index, node, before: beforeChain[index] }))
            .filter(
              ({ node, before }) =>
                node.moveName !== before.moveName ||
                (node.displayName ?? null) !== (before.displayName ?? null) ||
                JSON.stringify(node.attributes) !== JSON.stringify(before.attributes) ||
                node.specialNote !== before.specialNote,
            );

          // 末尾ノードに新しく増えた子（＝「直後に枝を追加」操作の追加分）
          const beforeTail = beforeChain[beforeChain.length - 1];
          const afterTail = afterChain[afterChain.length - 1];
          const newTailChildren = afterTail.children.slice(beforeTail.children.length);

          const cloneWithoutStats = (node: MoveNode): MoveNode => ({
            ...node,
            id: makeId(),
            branchStats: null,
            children: node.children.map(cloneWithoutStats),
          });

          let nextCharacters = state.characters;

          matchedAnchorIds
            .filter((anchorId) => anchorId !== selectedNodeId)
            .forEach((anchorId) => {
              const currentCharacter = nextCharacters.find((item) => item.id === characterId);
              const found = currentCharacter
                ? findNodeInComboTrees(currentCharacter.comboTrees, anchorId)
                : null;
              if (!found) return;

              const targetChain = collectChain(found.node, matchChainLength);
              if (!targetChain) return;

              const targetIds = targetChain.map((node) => node.id);
              const clonedNewChildren = newTailChildren.map(cloneWithoutStats);

              nextCharacters = updateComboTreeRoot(nextCharacters, characterId, found.tree.id, (root) => {
                let nextRoot = root;

                changedPositions.forEach(({ index, node }) => {
                  nextRoot = mapMoveNode(nextRoot, targetIds[index], (targetNode) => ({
                    ...targetNode,
                    moveName: node.moveName,
                    displayName: node.displayName,
                    attributes: node.attributes,
                    specialNote: node.specialNote,
                  }));
                });

                if (clonedNewChildren.length > 0) {
                  nextRoot = mapMoveNode(nextRoot, targetIds[targetIds.length - 1], (targetNode) => ({
                    ...targetNode,
                    children: [...targetNode.children, ...clonedNewChildren],
                  }));
                }

                return nextRoot;
              });
            });

          return { characters: nextCharacters, ...resetState };
        });
      },

      // ── 一致箇所を丸ごと置換 ──────────────────────────────────────────

      replaceModeAnchorId: null,
      replaceSelectedIds: [],
      replacementChainIds: null,

      startReplaceSelection: (nodeId) => {
        set({
          replaceModeAnchorId: nodeId,
          replaceSelectedIds: [],
          replacementChainIds: null,
          selectedNodeId: null,
        });
      },

      setReplaceSelectedIds: (nodeIds) => {
        set({ replaceSelectedIds: nodeIds });
      },

      cancelReplaceSelection: () => {
        set({ replaceModeAnchorId: null, replaceSelectedIds: [], replacementChainIds: null });
      },

      confirmReplaceSelection: () => {
        set((state) => {
          if (!state.replaceModeAnchorId) return { replaceModeAnchorId: null, replaceSelectedIds: [] };

          return {
            replaceModeAnchorId: null,
            replaceSelectedIds: [],
            replacementChainIds: [state.replaceModeAnchorId, ...state.replaceSelectedIds],
          };
        });
      },

      propagateReplaceChanges: (characterId) => {
        set((state) => {
          const { matchedAnchorIds, matchChainLength, replacementChainIds } = state;
          const resetState = {
            matchedAnchorIds: null,
            matchEditBeforeSnapshot: null,
            matchChainLength: 0,
            replacementChainIds: null,
          };

          if (!matchedAnchorIds || !replacementChainIds || replacementChainIds.length === 0) return resetState;

          const character = state.characters.find((item) => item.id === characterId);
          if (!character) return resetState;

          const replacementChain = replacementChainIds
            .map((id) => findNodeInComboTrees(character.comboTrees, id)?.node)
            .filter((node): node is MoveNode => node !== undefined);
          if (replacementChain.length !== replacementChainIds.length) return resetState;

          const replacementSourceAnchorId = replacementChainIds[0];

          const cloneAsSubtree = (chain: MoveNode[], tailChildren: MoveNode[]): MoveNode => {
            const [head, ...rest] = chain;
            return {
              ...head,
              id: makeId(),
              branchStats: null,
              children: rest.length > 0 ? [cloneAsSubtree(rest, tailChildren)] : tailChildren,
            };
          };

          let nextCharacters = state.characters;

          matchedAnchorIds
            .filter((anchorId) => anchorId !== replacementSourceAnchorId)
            .forEach((anchorId) => {
              const currentCharacter = nextCharacters.find((item) => item.id === characterId);
              const found = currentCharacter
                ? findNodeInComboTrees(currentCharacter.comboTrees, anchorId)
                : null;
              if (!found) return;

              const targetChain = collectChain(found.node, matchChainLength);
              if (!targetChain) return;

              // 置換範囲より下、各箇所が個別に持つ続き（枝分かれ後の内容）は保持する
              const preservedChildren = targetChain[targetChain.length - 1].children;
              const replacementSubtree = cloneAsSubtree(replacementChain, preservedChildren);

              nextCharacters = updateComboTreeRoot(nextCharacters, characterId, found.tree.id, (root) =>
                mapMoveNode(root, targetChain[0].id, () => replacementSubtree),
              );
            });

          return { characters: nextCharacters, ...resetState };
        });
      },
    }),
    {
      name: 'combo-lab-storage',

      partialize: (state) => ({
        theme: state.theme,
        commandDisplayMode: state.commandDisplayMode,
        isGuest: state.isGuest,
        // チュートリアル用キャラクターは編集内容を保存しない（アプリを開くたびに
        // 必ず新品の状態に戻したいため）。永続化対象からは常に除外する
        characters: state.characters.filter((character) => character.id !== TUTORIAL_CHARACTER_ID),
        collapsedNodeIds: state.collapsedNodeIds,
        expandedGroupIds: state.expandedGroupIds,
        moveStatsDatabase: state.moveStatsDatabase,
        // ゲストの場合は常にfalseのまま（markTutorialIntroSeenがゲスト時はここを
        // 更新せずsessionStorage側だけを更新するため）なので、そのまま含めても
        // 別アカウントのログイン時に誤って「見た扱い」が漏れ出す心配はない
        hasSeenTutorialIntro: state.hasSeenTutorialIntro,
        // ブラウザが別タブを開いた際にバックグラウンドのタブを破棄し、タブへ
        // 戻ってきた時にページを再読み込みすることがある（Chromeのメモリ節約機能等）。
        // これらの画面遷移状態を永続化しないと、そのたびにキャラ選択画面（ホーム）へ
        // 戻されてしまう不具合になっていたため、永続化対象に含める
        // （2026-09-14ユーザー指摘：別タブを見て戻るとホーム画面に戻ってしまう不具合）
        selectedCharacterId: state.selectedCharacterId,
        moveStatsCharacterId: state.moveStatsCharacterId,
      }),

      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<AppState> | undefined;

        // 保存済みデータが壊れている/空の場合は初期ロースターにフォールバックする。
        // SA1〜3の初期枠はこの機能の実装後に追加されたため、それより前に保存された
        // キャラには入っていない。読み込み時に不足していれば補完する
        const migratedCharacters = (
          Array.isArray(persisted?.characters) && persisted.characters.length > 0
            ? persisted.characters.map(migrateLegacyCharacter)
            : currentState.characters
        ).filter((character) => character.id !== TUTORIAL_CHARACTER_ID);

        // ロースターに後から追加されたキャラ（例: アルジュン）は、既にcharactersを
        // 保存済みの既存ユーザーのlocalStorageには入っていない。不足分だけ
        // createInitialCharacterRoster()側から補完する（2026-10-15ユーザー要望：
        // 新キャラ追加時、既存の保存データを持つユーザーにも反映されるようにする）
        const existingIds = new Set(migratedCharacters.map((character) => character.id));
        const missingRosterCharacters = createInitialCharacterRoster().filter(
          (character) => !existingIds.has(character.id),
        );
        const restoredCharacters = [...migratedCharacters, ...missingRosterCharacters].map((character) => ({
          ...character,
          moveList: resolveMoveListForLoad(character.moveList, character.id),
        }));

        const baseMoveStatsDatabase =
          canEditMoveStatsLocally() && persisted?.moveStatsDatabase
            ? normalizeMoveStatsDatabase(persisted.moveStatsDatabase)
            : MOVE_STATS_SEED;

        return {
          ...currentState,
          ...persisted,
          // チュートリアル用キャラクターは永続化対象外(partialize参照)のため、
          // 読み込みのたびに必ず新品の状態を追加し直す
          characters: [...restoredCharacters, createTutorialCharacter()],
          // 技データは「ローカル環境でのみ編集できる」運用のため、それ以外では常に
          // ビルド同梱の正本（MOVE_STATS_SEED）を使う。ローカル編集中の下書きだけ
          // localStorageの内容を採用する。ただしチュートリアルぶんは、ローカルの
          // 古い下書き（tutorial.json追加前に保存されたもの等）に入っていないと
          // 自動計算が働かなくなるため、常にMOVE_STATS_SEED側を優先して上書きする
          moveStatsDatabase: {
            ...baseMoveStatsDatabase,
            [TUTORIAL_CHARACTER_ID]: MOVE_STATS_SEED[TUTORIAL_CHARACTER_ID],
          },
          user: currentState.user,
          nickname: persisted?.isGuest ? 'ゲスト' : currentState.nickname,
          isPatchNotesModalOpen: false,
          selectedPatchNoteDate: null,
          selectedNodeId: null,
          // selectedCharacterId・moveStatsCharacterIdはpartializeで永続化しているため、
          // ここで上書きせず`...persisted`（上記でスプレッド済み）の値をそのまま使う。
          // 以前は開き直すたびにキャラ選択画面へ強制的に戻していたが、別タブを見て
          // 戻ってきただけでブラウザがページを再読み込みすることがあり、そのたびに
          // 手前の画面へ戻されてしまう不具合になっていたため、この画面遷移状態も
          // 保持するよう仕様変更した
          // （2026-09-14ユーザー指摘：別タブを見て戻るとホーム画面に戻ってしまう不具合）
        };
      },
    },
  ),
);

// ゲストモード（＝ポートフォリオの閲覧専用モード）では、ローカルの本物のデータではなく
// 固定のショーケースデータを表示する。selectCharacter等のツリー編集画面は共通で使うため、
// characters を読む箇所はこのフックに統一する（store.characters を直接ゲスト用に
// 上書きしてしまうと、その後ログインし直した際に本物のローカルデータを消してしまう）。
export function useVisibleCharacters(): Character[] {
  const isGuest = useAppStore((state) => state.isGuest);
  const characters = useAppStore((state) => state.characters);
  // チュートリアル用キャラクターはゲスト/ログインどちらでも常に一覧に含める
  // （state.charactersに常駐しているので、ここから拾って基本のリストに足すだけでよい）
  const tutorial = characters.find((character) => character.id === TUTORIAL_CHARACTER_ID);
  const base = isGuest ? SHOWCASE_CHARACTERS : characters.filter((character) => character.id !== TUTORIAL_CHARACTER_ID);
  return tutorial ? [...base, tutorial] : base;
}
