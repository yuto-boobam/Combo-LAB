// src/pages/MoveStatsPage.tsx
// 技ごとの基礎数値（ダメージ・Dゲージ回収量・SAゲージ回収量・Dゲージ削り値）を入力する画面。
// 将来的な「補正込みでコンボのダメージ・ゲージ回収量を自動計算する」機能の足掛かり。
// この数値は技表を見ながらまとめて入力するもので、頻繁に変える想定がないため、
// メインのコンボ編集画面（ComboTreePage）とは独立させ、キャラ選択画面の各カードの
// 小さなボタンからのみ入る導線にしている。
//
// 一覧に並べる技は、通常技（commonMoves.ts）＋キャラ固有技（Character.moveList）の全部。
// 必殺技は強度（弱/中/強/OD）ごとにダメージ等が変わるため、MoveNamePicker で実際に
// 選べる「弱波動拳」のような強度込みの文字列に展開して1行ずつ表示する
// （moveStatsDatabase のキーもこの文字列と揃える）。
//
// 複数ヒット技（例: 三段技で200/200/400ダメージ）は「複数ヒット」にチェックを入れると
// 段ごとの数値を個別入力できる。コンボ中に何段目から何段目まで当たったかを選んで
// 該当区間の合計を自動計算する機能は別途（ノード側）実装する。
//
// 技データはComboTree等とは別に moveStatsDatabase（キャラID→技名→技データ）として持ち、
// キャラのコンボ保存とは独立して「全キャラぶんまとめて1ファイル」でバックアップできるように
// している（エクスポート/インポートはキャラ選択画面のHeaderの「バックアップ」メニューから行う）。
//
// この技データはビルドに同梱される共有の参照情報（src/data/moveStatsSeed.ts）で、
// ゲスト含む全ユーザーが最初から閲覧できる。編集はメンテナがローカル環境で
// npm run devした時だけ行える（詳細は src/utils/localEditAccess.ts 参照）。

import { useState } from 'react';
import type { CSSProperties, WheelEvent } from 'react';
import { useAppStore, useVisibleCharacters } from '../store';
import Header from '../components/Header';
import AccordionSection from '../components/AccordionSection';
import type { CancelType, MoveCommand, MoveDefinition, MoveHitStats, MoveStats, MoveStrength, SuperArtLevel } from '../types';
import { SUPER_ART_LEVELS } from '../types';
import { NORMAL_MOVE_NAMES, SYSTEM_MOVE_NAMES } from '../data/commonMoves';
import { canEditMoveStatsLocally, canConfigureMoveDefinitionsLocally } from '../utils/localEditAccess';
import { deriveCancelableSuperArtNames } from '../utils/cancelType';
import { CommandEditor } from '../components/combo/CommandEditor';
import { ButtonIcon } from '../components/icons/ButtonIcon';
import { parseMoveNameBadges } from '../utils/parseNormalMoveName';
import { buildSpecialMoveRows, parseOdComboStrengths } from '../utils/moveCommandDisplay';

// number欄にフォーカスしたままマウスホイールを回すと、ブラウザの既定動作で値が
// 意図せず増減してしまう（技データを見ながらスクロールしている時の誤操作事故になりやすい）
// ため、フォーカスを外してホイール操作を無効化する（2026-09-29ユーザー指摘）
function blurOnWheel(event: WheelEvent<HTMLInputElement>) {
  event.currentTarget.blur();
}

// 技名の右に出す「コマンド入力」欄の、折りたたんだ状態での短い表示文字列
function formatCommandPreview(command: MoveCommand | undefined): string {
  if (!command) return '未登録';
  if (command.kind === 'automatic') return '自動派生';
  const directions = command.directions.length > 0 ? command.directions.join('') : '（方向なし）';
  return `${directions}+${command.button}`;
}

// 「キャンセルの種類」ボタンは通常技・必殺技で共通（2026-10-20ユーザー指定で統一。
// SAへのキャンセル可否はcancelableSuperArts側のSA1/SA2/SA3ボタンで個別に選ぶ）。
// 「不可」は一番最後（SAボタン群よりも後）に表示するため分けて持つ
// （2026-10-20ユーザー指摘：不可は一番最後にあるべき）
const CANCEL_TYPE_OPTIONS: CancelType[] = ['全般', '一部の必殺'];
const CANCEL_TYPE_IMPOSSIBLE: CancelType[] = ['不可'];

// 数値ではなく自由記述の文字列として保存するフィールド（modifierのみ。有利フレームは
// 2026-09-29ユーザー要望で技データ側から削除し、枝ごとの「プラスフレーム」欄への
// 都度手入力に一本化した）
const TEXT_HIT_FIELDS = new Set<keyof MoveHitStats>(['modifier']);

const EMPTY_HIT: MoveHitStats = {
  damage: null,
  modifier: '',
  dGaugeGain: null,
  saGaugeGain: null,
  dGaugeChip: null,
  dGaugeChipPunishCounter: null,
  minDamageGuaranteePercent: null,
  dGaugeGainDuringRush: null,
  cancelType: null,
  cancelableSuperArts: [],
};
const EMPTY_STATS: MoveStats = {
  isMultiHit: false,
  hits: [EMPTY_HIT],
  cancelableSuperArtNames: [],
  sharesModifierAcrossHits: false,
};

type SectionKey = 'normal' | 'special' | 'superArt' | 'system';

export function MoveStatsPage() {
  const isGuest = useAppStore((state) => state.isGuest);
  const characterId = useAppStore((state) => state.moveStatsCharacterId);
  const closeMoveStatsEditor = useAppStore((state) => state.closeMoveStatsEditor);
  const moveStatsDatabase = useAppStore((state) => state.moveStatsDatabase);
  const characters = useVisibleCharacters();
  const character = characters.find((item) => item.id === characterId);
  const readOnly = isGuest || !canEditMoveStatsLocally();

  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    normal: true,
    special: false,
    superArt: false,
    system: false,
  });
  const toggleSection = (key: SectionKey) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  // characterIdが不正（インポート直後の不整合等）な場合はキャラ選択に戻す
  if (!character) {
    closeMoveStatsEditor();
    return null;
  }

  const moveStats = moveStatsDatabase[character.id] ?? {};

  const uniqueMoves = character.moveList.filter((move) => move.category === 'unique');
  const specialMoves = character.moveList.filter((move) => move.category === 'special');
  const superArtMoves = character.moveList.filter((move) => move.category === 'superArt');

  const normalMoveNames = [...NORMAL_MOVE_NAMES, ...uniqueMoves.map((move) => move.name)];
  // 特殊性能あり（hasSpecialVariant）の技は、強度ごとに登録された選択肢を持つ場合だけ
  // 実際にノードで確定する名前（`${強度}${技名}(${特殊性能})`）ごとに1行ずつ並べる。
  // 選択肢がない強度は特殊性能なしのプレーンな1行のまま（src/utils/specialVariant.ts参照）。
  // strengthMode==='level'な技（イングリッドのビーム等、強度に依存しない技）は強度を挟まず
  // specialVariantOptionsを直接展開する（SAと同じ考え方）。さらに、Lv.を含む選択肢は
  // 「OD使用」時に別データを参照する仕組みになっているため、OD版の行もあわせて用意する
  // （src/utils/comboGaugeCalc.ts の applyOdVariantLookup 参照）。ただし最小Lv.は通常版
  // でしか、最大Lv.はOD版でしか実際には選べない（コンボ登録画面でボタンごと押せなく
  // なっている）ため、その組み合わせの行はそもそも作らない。
  // strengthMode==='none'（強度が存在しない技）は`${技名}`の1行だけ、'normalOd'
  // （強度が無印とODの2つだけの技）は`${技名}`/`OD${技名}`の2行だけを用意する
  // （どちらも特殊性能の選択肢は持たない簡易モード。MoveNamePicker.tsx参照）
  // 技データ画面の「コマンド入力」欄（技名→コマンド入力の欄に表示するCommandEditor）は、
  // 強度ごとに複数行へ展開された後も元のMoveDefinition（コマンドは強度に関わらず共通）を
  // 編集できるよう、行名→MoveDefinitionの対応を名前生成と同時に作る
  // （2026-10-24ユーザー要望：技名の右にコマンド入力を表示したい）
  // 各行の強度（弱/中/強/OD）もあわせて持つ：コマンド入力欄のアイコンを強度に応じて
  // 色分けし、ODは「任意のボタン2つ」を表すため丸アイコンを2つ並べて表示するのに使う
  // （2026-10-28ユーザー要望）。strengthMode==='level'（イングリッドのビーム等）・
  // 'none'（強度の無い技）は強度の概念が無いため付けない。'normalOd'（無印/ODの2択のみ）は
  // OD側の行にだけ付ける（無印側は弱中強のどれか判別できないため）
  const specialMoveNamePairs = buildSpecialMoveRows(specialMoves);
  const specialMoveNames = specialMoveNamePairs.map((pair) => pair.name);
  const moveDefinitionByRowName = new Map<string, MoveDefinition>([
    ...uniqueMoves.map((move): [string, MoveDefinition] => [move.name, move]),
    ...specialMoveNamePairs.map((pair): [string, MoveDefinition] => [pair.name, pair.move]),
  ]);
  const moveStrengthByRowName = new Map<string, MoveStrength | undefined>(
    specialMoveNamePairs.map((pair) => [pair.name, pair.strength]),
  );
  const superArtMoveNames = superArtMoves.flatMap((move) =>
    move.hasSpecialVariant && move.specialVariantOptions && move.specialVariantOptions.length > 0
      ? move.specialVariantOptions.map((variant) => `${move.name}(${variant})`)
      : [move.name],
  );

  return (
    <div className="flex flex-col h-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
      <Header onLogoClick={closeMoveStatsEditor} title={`${character.name} の技データ`} character={character} />

      <main style={styles.main}>
        <div style={styles.list}>
          <p style={styles.hint}>
            コンボのダメージ・ゲージ回収量を将来自動計算するための、技ごとの基礎数値です。空欄のままでも他の機能には影響しません。
            エクスポート・インポートはキャラ選択画面の「バックアップ」から行えます。
            {!readOnly ? null : (
              <>
                {' '}
                {isGuest
                  ? '閲覧専用モードのため編集はできません。'
                  : 'この数値はローカル環境（npm run dev）でのみ編集できます。'}
              </>
            )}
          </p>

          <AccordionSection
            title="通常技・特殊技"
            icon="👊"
            count={normalMoveNames.length}
            isOpen={openSections.normal}
            onToggle={() => toggleSection('normal')}
          >
            <MoveStatsTable
              characterId={character.id}
              moveNames={normalMoveNames}
              moveStats={moveStats}
              readOnly={readOnly}
              cancelTypeOptions={CANCEL_TYPE_OPTIONS}
              showSuperArtCancelButtons
              moveDefinitionByRowName={moveDefinitionByRowName}
              moveStrengthByRowName={moveStrengthByRowName}
            />
          </AccordionSection>

          <AccordionSection
            title="必殺技"
            icon="🔥"
            count={specialMoveNames.length}
            isOpen={openSections.special}
            onToggle={() => toggleSection('special')}
          >
            {specialMoveNames.length > 0 ? (
              <MoveStatsTable
                characterId={character.id}
                moveNames={specialMoveNames}
                moveStats={moveStats}
                readOnly={readOnly}
                cancelTypeOptions={CANCEL_TYPE_OPTIONS}
                showSuperArtCancelButtons
                moveDefinitionByRowName={moveDefinitionByRowName}
                moveStrengthByRowName={moveStrengthByRowName}
              />
            ) : (
              <p style={styles.emptyHint}>
                まだ必殺技が登録されていません。コンボ編集画面の技名選択欄から登録してください。
              </p>
            )}
          </AccordionSection>

          <AccordionSection
            title="SA"
            icon="⚡"
            count={superArtMoveNames.length}
            isOpen={openSections.superArt}
            onToggle={() => toggleSection('superArt')}
          >
            <MoveStatsTable
              characterId={character.id}
              moveNames={superArtMoveNames}
              moveStats={moveStats}
              readOnly={readOnly}
              lastChipColumnLabel="ヒット"
              showMinGuaranteeColumn
              showDuringRushColumn
              saGaugeColumnLabel="SAゲージ消費量"
            />
          </AccordionSection>

          <AccordionSection
            title="共通システム"
            icon="⚙️"
            count={SYSTEM_MOVE_NAMES.length}
            isOpen={openSections.system}
            onToggle={() => toggleSection('system')}
          >
            <MoveStatsTable
              characterId={character.id}
              moveNames={SYSTEM_MOVE_NAMES}
              moveStats={moveStats}
              readOnly={readOnly}
            />
          </AccordionSection>
        </div>
      </main>
    </div>
  );
}

function MoveStatsTable({
  characterId,
  moveNames,
  moveStats,
  readOnly,
  lastChipColumnLabel = 'パニカン',
  showMinGuaranteeColumn = false,
  showDuringRushColumn = false,
  saGaugeColumnLabel = 'SAゲージ回収',
  cancelTypeOptions = [],
  showSuperArtCancelButtons = false,
  moveDefinitionByRowName,
  moveStrengthByRowName,
}: {
  characterId: string;
  moveNames: string[];
  moveStats: Record<string, MoveStats>;
  readOnly: boolean;
  // SAはパニッシュカウンターで数値が変わらず「ヒット時」の削り値の方が意味を持つため、
  // 最後の削り列のラベルだけ呼び出し元(superArtセクション)で差し替えられるようにする
  lastChipColumnLabel?: string;
  // 「最低保証値」列はコンボ補正で減っても割合を下回らないSA特有の値のため、
  // superArtセクションだけ表示する
  showMinGuaranteeColumn?: boolean;
  // 「Dゲージ回復（ラッシュ中）」列は、キャンセルラッシュ中だけ回復量が変わるSA特有の値のため、
  // superArtセクションだけ表示する
  showDuringRushColumn?: boolean;
  // SA自身は撃つとSAゲージを「消費」する（他の技のようにヒットで「回収」するわけではない）ため、
  // superArtセクションだけラベルを差し替えられるようにする
  saGaugeColumnLabel?: string;
  // 「キャンセルの種類」欄（段ごと）に出す選択肢。空配列（省略時）なら欄自体を出さない。
  // SA自身からSAへのキャンセルは無いため、superArt/systemセクションでは渡さない。
  cancelTypeOptions?: CancelType[];
  // SA1/SA2/SA3への個別キャンセル可否ボタンを出すか。SA自身からSAへのキャンセルは
  // 無いため、normal/specialセクションだけtrueで渡す（2026-10-20ユーザー指定）
  showSuperArtCancelButtons?: boolean;
  // 行名→MoveDefinitionの対応。渡された技（特殊技・必殺技のみ。通常技や共通システムは
  // MoveDefinitionを持たないため対象外）だけ、技名の右に「コマンド入力」を出す
  // （2026-10-24ユーザー要望：技名→コマンド入力→複数ヒット、の順に並べたい）
  moveDefinitionByRowName?: Map<string, MoveDefinition>;
  // 行名→強度（弱/中/強/OD）の対応。必殺技のコマンド入力欄アイコンの色分け・OD時の
  // 2連アイコン表示に使う（技名自体に強度が含まれない行は未設定のまま。2026-10-28ユーザー要望）
  moveStrengthByRowName?: Map<string, MoveStrength | undefined>;
}) {
  const setMoveStats = useAppStore((state) => state.setMoveStats);
  const setMoveDefinitionCommand = useAppStore((state) => state.setMoveDefinitionCommand);
  const [openCommandMoveId, setOpenCommandMoveId] = useState<string | null>(null);
  const canEditCommand = canConfigureMoveDefinitionsLocally();

  const toggleMultiHit = (moveName: string) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    setMoveStats(
      characterId,
      moveName,
      current.isMultiHit
        ? { ...current, isMultiHit: false, hits: [current.hits[0] ?? EMPTY_HIT] }
        : { ...current, isMultiHit: true, hits: [current.hits[0] ?? EMPTY_HIT, EMPTY_HIT] },
    );
  };

  const toggleSharesModifierAcrossHits = (moveName: string) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    setMoveStats(characterId, moveName, {
      ...current,
      sharesModifierAcrossHits: !current.sharesModifierAcrossHits,
    });
  };

  // この段（複数ヒット技なら段ごと、単発技ならhits[0]）でのキャンセルの種類を選ぶ
  // （同じ種類をもう一度押すと選択解除。2段技で両方の段が別々の種類を持てる）
  const setHitCancelType = (moveName: string, hitIndex: number, cancelType: CancelType) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    const nextHits = current.hits.map((hit, index) =>
      index === hitIndex
        ? { ...hit, cancelType: hit.cancelType === cancelType ? null : cancelType }
        : hit,
    );
    setMoveStats(characterId, moveName, { ...current, hits: nextHits });
  };

  // この段からSAの指定レベルへキャンセルできるかをON/OFFする（複数選択可。例: SA2と
  // SA3の両方を選べる）。MoveStats.cancelableSuperArtNamesは全段の和集合として
  // 自動導出する（2026-10-20ユーザー指定）
  const toggleHitSuperArtCancel = (moveName: string, hitIndex: number, level: SuperArtLevel) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    const nextHits = current.hits.map((hit, index) =>
      index === hitIndex
        ? {
            ...hit,
            cancelableSuperArts: hit.cancelableSuperArts.includes(level)
              ? hit.cancelableSuperArts.filter((l) => l !== level)
              : [...hit.cancelableSuperArts, level],
          }
        : hit,
    );
    setMoveStats(characterId, moveName, {
      ...current,
      hits: nextHits,
      cancelableSuperArtNames: deriveCancelableSuperArtNames(nextHits),
    });
  };

  const updateHitField = (
    moveName: string,
    hitIndex: number,
    field: keyof MoveHitStats,
    rawValue: string,
  ) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    const value = TEXT_HIT_FIELDS.has(field) ? rawValue : rawValue === '' ? null : Number(rawValue);
    setMoveStats(characterId, moveName, {
      ...current,
      hits: current.hits.map((hit, index) => (index === hitIndex ? { ...hit, [field]: value } : hit)),
    });
  };

  // SA専用。「Dゲージ回復（ヒット/ラッシュ中）」の1欄に「A/B」形式でまとめて入力させ、
  // 内部的にはdGaugeGain（ヒット時）とdGaugeGainDuringRush（キャンセルラッシュ中）の
  // 2つの数値へ分けて保存する（2026-09-29ユーザー指摘：SAだけ項目数が多く右にはみ出るため、
  // 列を1つに減らしたい）
  const updateDGaugeGainWithRush = (moveName: string, hitIndex: number, rawValue: string) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    const toNullableNumber = (raw: string) => {
      if (raw.trim() === '') return null;
      const n = Number(raw);
      return Number.isNaN(n) ? null : n;
    };
    const [rawGain = '', rawGainDuringRush = ''] = rawValue.split('/');
    const dGaugeGain = toNullableNumber(rawGain);
    const dGaugeGainDuringRush = toNullableNumber(rawGainDuringRush);
    setMoveStats(characterId, moveName, {
      ...current,
      hits: current.hits.map((hit, index) =>
        index === hitIndex ? { ...hit, dGaugeGain, dGaugeGainDuringRush } : hit,
      ),
    });
  };

  const addHit = (moveName: string) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    setMoveStats(characterId, moveName, { ...current, hits: [...current.hits, EMPTY_HIT] });
  };

  const removeHit = (moveName: string, hitIndex: number) => {
    const current = moveStats[moveName] ?? EMPTY_STATS;
    if (current.hits.length <= 1) return; // 最低1段は残す
    setMoveStats(characterId, moveName, {
      ...current,
      hits: current.hits.filter((_, index) => index !== hitIndex),
    });
  };

  const extraColumnCount = [showMinGuaranteeColumn].filter(Boolean).length;
  // repeat(0, ...)はCSS的に不正な値になり、grid-template-columns全体が無視されて
  // レイアウトが崩れる（全項目が縦積みになる）ため、0件の時は丸ごと省略する
  const extraColumnsTemplate = extraColumnCount > 0 ? ` repeat(${extraColumnCount}, 84px)` : '';
  const rowGridStyle = {
    ...styles.hitRow,
    gridTemplateColumns: `54px 84px minmax(120px, 1fr) repeat(4, 84px)${extraColumnsTemplate} 20px`,
  };

  return (
    <div style={styles.moveList}>
      <div style={{ ...rowGridStyle, ...styles.headerRow }}>
        <span style={styles.hitLabelCell} />
        <span style={styles.numHeaderCell}>ダメージ</span>
        <span style={styles.modHeaderCell}>補正</span>
        <span style={styles.numHeaderCell}>
          Dゲージ回復<br />（{showDuringRushColumn ? 'ヒット/ラッシュ中' : 'ヒット'}）
        </span>
        <span style={styles.numHeaderCell}>{saGaugeColumnLabel}</span>
        <span style={styles.numHeaderCell}>Dゲージ削り<br />（ガード）</span>
        <span style={styles.numHeaderCell}>Dゲージ削り<br />（{lastChipColumnLabel}）</span>
        {showMinGuaranteeColumn && (
          <span style={styles.numHeaderCell}>最低保証値<br />（%）</span>
        )}
        <span style={styles.hitRemoveCell} />
      </div>

      {moveNames.map((moveName) => {
        const stats = moveStats[moveName] ?? EMPTY_STATS;
        const move = moveDefinitionByRowName?.get(moveName);
        // 通常技・コマンド技・ターゲットコンボは技名自体に強度・ボタンが規則的に含まれて
        // いるため、登録なしで色分けマークを出せる（段ごとに複数表示。2026-10-24/27
        // ユーザー要望）
        const nameBadges = parseMoveNameBadges(moveName);
        const moveStrength = moveStrengthByRowName?.get(moveName);
        const odComboStrengths = moveStrength === 'OD' ? parseOdComboStrengths(moveName) : null;

        return (
          <div key={moveName} style={styles.moveBlock}>
            <div style={styles.moveHeaderRow}>
              {nameBadges && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {nameBadges.map((badge, index) => (
                    <span key={index} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                      {badge.direction && (
                        <>
                          <span style={styles.commandArrow}>{badge.direction}</span>
                          <span style={{ fontSize: 16, color: 'var(--text-primary)', fontWeight: 900 }}>＋</span>
                        </>
                      )}
                      <ButtonIcon button={badge.button} strength={badge.strength} size={28} />
                    </span>
                  ))}
                </span>
              )}
              <span style={styles.nameCell}>{moveName}</span>

              {move?.requiredPrecedingMoveName && (
                <span style={styles.precedingMoveHint}>（{move.requiredPrecedingMoveName}の後に）</span>
              )}

              {move && (
                <button
                  type="button"
                  className="btn-ghost"
                  style={styles.commandPreviewButton}
                  disabled={!canEditCommand}
                  onClick={() => setOpenCommandMoveId((id) => (id === move.id ? null : move.id))}
                  title="コマンド（この技の強度違いすべてで共通です）"
                >
                  {move.command?.kind === 'input' ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {move.command.directions.map((direction, index) => (
                        <span key={index} style={styles.commandArrow}>{direction}</span>
                      ))}
                      {move.command.directions.length > 0 && (
                        <span style={{ fontSize: 16, fontWeight: 900, color: 'var(--text-primary)' }}>＋</span>
                      )}
                      {moveStrength === 'OD' ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                          <ButtonIcon
                            button={move.command.button}
                            strength={odComboStrengths?.[0]}
                            size={22}
                          />
                          <ButtonIcon
                            button={move.command.button}
                            strength={odComboStrengths?.[1]}
                            size={22}
                          />
                        </span>
                      ) : (
                        <ButtonIcon
                          button={move.command.button}
                          strength={moveStrength ?? move.command.buttonStrength}
                          size={22}
                        />
                      )}
                    </span>
                  ) : (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{formatCommandPreview(move.command)}</span>
                  )}
                </button>
              )}

              <label style={styles.multiHitLabel}>
                <input
                  type="checkbox"
                  checked={stats.isMultiHit}
                  disabled={readOnly}
                  onChange={() => toggleMultiHit(moveName)}
                />
                複数ヒット
              </label>

              {stats.isMultiHit && (
                <label style={styles.multiHitLabel} title="同じ技が複数回ヒットしているだけの場合はオン（強Kの1・2段目等）。別々の技を繋いだターゲットコンボの場合はオフのまま">
                  <input
                    type="checkbox"
                    checked={stats.sharesModifierAcrossHits}
                    disabled={readOnly}
                    onChange={() => toggleSharesModifierAcrossHits(moveName)}
                  />
                  段ごとに補正を分けない
                </label>
              )}
            </div>

            {move && openCommandMoveId === move.id && (
              <div style={styles.commandEditorBlock}>
                <CommandEditor
                  command={move.command}
                  onChange={(command) => setMoveDefinitionCommand(characterId, move.id, command)}
                />
              </div>
            )}

            {stats.isMultiHit ? (
              <div style={styles.hitsBlock}>
                {stats.hits.map((hit, index) => (
                  <div key={index} style={styles.hitBlock}>
                    {(cancelTypeOptions.length > 0 || showSuperArtCancelButtons) && (
                      <div style={styles.cancelRow}>
                        <span style={styles.cancelRowLabel}>{index + 1}段目のキャンセル</span>
                        {cancelTypeOptions.length > 0 && (
                          <CancelTypeButtons
                            options={cancelTypeOptions}
                            value={hit.cancelType}
                            readOnly={readOnly}
                            onSelect={(cancelType) => setHitCancelType(moveName, index, cancelType)}
                          />
                        )}
                        {showSuperArtCancelButtons && (
                          <SuperArtCancelButtons
                            value={hit.cancelableSuperArts}
                            readOnly={readOnly}
                            onToggle={(level) => toggleHitSuperArtCancel(moveName, index, level)}
                          />
                        )}
                        {cancelTypeOptions.length > 0 && (
                          <CancelTypeButtons
                            options={CANCEL_TYPE_IMPOSSIBLE}
                            value={hit.cancelType}
                            readOnly={readOnly}
                            onSelect={(cancelType) => setHitCancelType(moveName, index, cancelType)}
                          />
                        )}
                      </div>
                    )}

                    <div style={rowGridStyle}>
                      <span style={styles.hitLabelCell}>{index + 1}段目</span>
                      <HitFields
                        hit={hit}
                        hitIndex={index}
                        sharesModifierAcrossHits={stats.sharesModifierAcrossHits}
                        readOnly={readOnly}
                        showMinGuaranteeColumn={showMinGuaranteeColumn}
                        showDuringRushColumn={showDuringRushColumn}
                        onChange={(field, value) => updateHitField(moveName, index, field, value)}
                        onChangeDGaugeGainWithRush={(value) => updateDGaugeGainWithRush(moveName, index, value)}
                      />
                      <span style={styles.hitRemoveCell}>
                        <button
                          type="button"
                          title="この段を削除"
                          style={styles.hitRemoveButton}
                          disabled={readOnly || stats.hits.length <= 1}
                          onClick={() => removeHit(moveName, index)}
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  className="btn-ghost"
                  style={styles.addHitButton}
                  disabled={readOnly}
                  onClick={() => addHit(moveName)}
                >
                  ＋ 段を追加
                </button>
              </div>
            ) : (
              <div style={styles.hitBlock}>
                {(cancelTypeOptions.length > 0 || showSuperArtCancelButtons) && (
                  <div style={styles.cancelRow}>
                    <span style={styles.cancelRowLabel}>キャンセル</span>
                    {cancelTypeOptions.length > 0 && (
                      <CancelTypeButtons
                        options={cancelTypeOptions}
                        value={stats.hits[0]?.cancelType ?? null}
                        readOnly={readOnly}
                        onSelect={(cancelType) => setHitCancelType(moveName, 0, cancelType)}
                      />
                    )}
                    {showSuperArtCancelButtons && (
                      <SuperArtCancelButtons
                        value={stats.hits[0]?.cancelableSuperArts ?? []}
                        readOnly={readOnly}
                        onToggle={(level) => toggleHitSuperArtCancel(moveName, 0, level)}
                      />
                    )}
                    {cancelTypeOptions.length > 0 && (
                      <CancelTypeButtons
                        options={CANCEL_TYPE_IMPOSSIBLE}
                        value={stats.hits[0]?.cancelType ?? null}
                        readOnly={readOnly}
                        onSelect={(cancelType) => setHitCancelType(moveName, 0, cancelType)}
                      />
                    )}
                  </div>
                )}

                <div style={rowGridStyle}>
                  <span style={styles.hitLabelCell} />
                  <HitFields
                    hit={stats.hits[0] ?? EMPTY_HIT}
                    hitIndex={0}
                    sharesModifierAcrossHits={stats.sharesModifierAcrossHits}
                    readOnly={readOnly}
                    showMinGuaranteeColumn={showMinGuaranteeColumn}
                    showDuringRushColumn={showDuringRushColumn}
                    onChange={(field, value) => updateHitField(moveName, 0, field, value)}
                    onChangeDGaugeGainWithRush={(value) => updateDGaugeGainWithRush(moveName, 0, value)}
                  />
                  <span style={styles.hitRemoveCell} />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// この段（複数ヒット技は段ごと、単発技は1回）のキャンセルの種類を選ぶ。選択肢は
// 呼び出し側から渡す（通常技/必殺技で内容が異なるため。2026-08-27ユーザー指定）。
// もう一度同じボタンを押すと選択解除（他のトグルボタン群と同じ考え方）。
// SAキャンセルのボタン群（SuperArtCancelButtons）と縦に並べると行数が増えて
// スクロールが多くなるため、呼び出し側で1つの行にまとめて表示する
// （2026-10-20ユーザー指摘。ラベルは呼び出し側が1つだけ出す）
function CancelTypeButtons({
  options,
  value,
  readOnly,
  onSelect,
}: {
  options: CancelType[];
  value: CancelType | null;
  readOnly: boolean;
  onSelect: (cancelType: CancelType) => void;
}) {
  return (
    <>
      {options.map((cancelType) => {
        const active = value === cancelType;
        return (
          <button
            key={cancelType}
            type="button"
            disabled={readOnly}
            onClick={() => onSelect(cancelType)}
            style={{
              ...styles.cancelPill,
              borderColor: active ? 'var(--accent)' : 'var(--border)',
              background: active ? 'var(--accent)' : 'var(--bg-elevated)',
              color: active ? '#fff' : 'var(--text-secondary)',
              cursor: readOnly ? 'default' : 'pointer',
            }}
          >
            {cancelType}
          </button>
        );
      })}
    </>
  );
}

// この段からSAの各レベル（SA1/SA2/SA3）へキャンセルできるかを個別にON/OFFする
// （複数選択可。2026-10-20ユーザー指定）。CancelTypeButtonsと同じ行にまとめて表示する
function SuperArtCancelButtons({
  value,
  readOnly,
  onToggle,
}: {
  value: SuperArtLevel[];
  readOnly: boolean;
  onToggle: (level: SuperArtLevel) => void;
}) {
  return (
    <>
      {SUPER_ART_LEVELS.map((level) => {
        const active = value.includes(level);
        return (
          <button
            key={level}
            type="button"
            disabled={readOnly}
            onClick={() => onToggle(level)}
            style={{
              ...styles.cancelPill,
              borderColor: active ? 'var(--accent)' : 'var(--border)',
              background: active ? 'var(--accent)' : 'var(--bg-elevated)',
              color: active ? '#fff' : 'var(--text-secondary)',
              cursor: readOnly ? 'default' : 'pointer',
            }}
          >
            {level}
          </button>
        );
      })}
    </>
  );
}

// damageModifierCalc.tsの計算上、この段の補正欄に書いても無視される補正の種類を判定する。
// 「始動補正」が効くかどうかは技の何段目かではなく、実際に組んだコンボでその段が最初の
// ヒットとして選ばれたか（展開後の0番目になるか）で決まり、技データ編集画面側では
// どの段がそうなり得るかを判定できないため、段番号だけを理由にした警告は出さない
// （2026-10-20ユーザー指摘：2段目以降が始動技として使われる技がある。以前は「2段目以降は
// コンボ全体の1発目にしかなり得ない」という誤った前提で警告していた）。
// 一方、sharesModifierAcrossHits=true（「段ごとに補正を分けない」＝強Kの2段目等、同じ技が
// 複数回ヒットしているだけの場合）の非1段目は、技の段番号に関わらず標準テーブルの段を
// 進めない（advanceを呼ばない）ため「即時補正」以外（始動補正/コンボ補正/乗算補正）が
// 丸ごと無視される（damageModifierCalc.tsのsharesTableStepWithPreviousの早期returnを参照）。
// こちらは段番号ではなく「このフラグがオンの非1段目かどうか」で確実に判定できるため、
// 引き続き警告する（2026-08-27ユーザー指定）
const SHARED_NON_FIRST_HIT_INEFFECTIVE_KEYWORDS = ['始動補正', 'コンボ補正', '乗算補正'];

function HitFields({
  hit,
  hitIndex,
  sharesModifierAcrossHits,
  readOnly,
  showMinGuaranteeColumn = false,
  showDuringRushColumn = false,
  onChange,
  onChangeDGaugeGainWithRush,
}: {
  hit: MoveHitStats;
  // このHitFieldsが技の何段目か（0始まり）
  hitIndex: number;
  // 呼び出し元の技のMoveStats.sharesModifierAcrossHits（「段ごとに補正を分けない」）
  sharesModifierAcrossHits: boolean;
  readOnly: boolean;
  showMinGuaranteeColumn?: boolean;
  showDuringRushColumn?: boolean;
  onChange: (field: keyof MoveHitStats, rawValue: string) => void;
  // showDuringRushColumn時だけ使う。「Dゲージ回復（ヒット/ラッシュ中）」欄の生テキスト
  // （例:「0/2000」）をそのまま渡す。呼び出し側でdGaugeGain/dGaugeGainDuringRushの
  // 2つへ分けて保存する（下記dGaugeGainDraft参照）
  onChangeDGaugeGainWithRush?: (rawValue: string) => void;
}) {
  const isSharedNonFirstHit = sharesModifierAcrossHits && hitIndex > 0;
  const ineffectiveKeywords = isSharedNonFirstHit ? SHARED_NON_FIRST_HIT_INEFFECTIVE_KEYWORDS : [];
  const hasIneffectiveModifier = ineffectiveKeywords.some((keyword) => hit.modifier.includes(keyword));
  const modifierWarningTitle = !hasIneffectiveModifier
    ? undefined
    : '「段ごとに補正を分けない」がオンのため、この段では「即時補正」以外（始動補正・コンボ補正・乗算補正）は計算に反映されません（1段目の補正だけがコンボ全体の計算に使われます）';
  // cancelTypeのような文字列/オブジェクト項目を誤ってinputのvalueへ渡さないよう、数値項目だけに絞った型にする
  type NumericHitField = Extract<
    keyof MoveHitStats,
    'dGaugeGain' | 'saGaugeGain' | 'dGaugeChip' | 'dGaugeChipPunishCounter' | 'minDamageGuaranteePercent'
  >;
  // showDuringRushColumn（SA専用）時は、dGaugeGainを他のSA固有欄（最低保証値/ラッシュ中）と
  // まとめて1列に収めるため、通常の数値欄一覧からは外し、下の専用入力に置き換える
  // （2026-09-29ユーザー指摘：SAだけ項目が多く右にはみ出るため列数を減らしたい）
  const baseNumberFields: { key: NumericHitField }[] = [
    ...(showDuringRushColumn ? [] : [{ key: 'dGaugeGain' as const }]),
    { key: 'saGaugeGain' },
    { key: 'dGaugeChip' },
    { key: 'dGaugeChipPunishCounter' },
  ];
  const extraNumberFields: { key: NumericHitField }[] = [
    ...(showMinGuaranteeColumn ? [{ key: 'minDamageGuaranteePercent' as const }] : []),
  ];

  // 「Dゲージ回復（ヒット/ラッシュ中）」欄の下書き。入力途中の文字列（例:「0/」を打った直後）
  // をそのまま保持したいので、分解済みの2つの数値そのものとは別にローカルで持つ
  // （customStarterDraftと同じ考え方。詳細はBranchStatsEditor.tsx参照）
  const [dGaugeGainDraft, setDGaugeGainDraft] = useState(() =>
    hit.dGaugeGain === null && hit.dGaugeGainDuringRush === null
      ? ''
      : `${hit.dGaugeGain ?? ''}/${hit.dGaugeGainDuringRush ?? ''}`,
  );

  return (
    <>
      <input
        type="number"
        className="input-field"
        style={styles.numInput}
        value={hit.damage ?? ''}
        readOnly={readOnly}
        onChange={(event) => onChange('damage', event.target.value)}
        onWheel={blurOnWheel}
      />
      <input
        type="text"
        className="input-field"
        style={{
          ...styles.modInput,
          ...(hasIneffectiveModifier ? styles.modInputWarning : null),
        }}
        title={modifierWarningTitle}
        value={hit.modifier}
        readOnly={readOnly}
        onChange={(event) => onChange('modifier', event.target.value)}
      />
      {showDuringRushColumn && (
        <input
          type="text"
          className="input-field"
          style={styles.numInput}
          placeholder="0/2000"
          title="「ヒット時/ラッシュ中」の順に「/」で区切って入力（例: 0/2000）"
          value={dGaugeGainDraft}
          readOnly={readOnly}
          onChange={(event) => setDGaugeGainDraft(event.target.value)}
          onBlur={() => onChangeDGaugeGainWithRush?.(dGaugeGainDraft)}
        />
      )}
      {baseNumberFields.map(({ key }) => (
        <input
          key={key}
          type="number"
          className="input-field"
          style={styles.numInput}
          value={hit[key] ?? ''}
          readOnly={readOnly}
          onChange={(event) => onChange(key, event.target.value)}
          onWheel={blurOnWheel}
        />
      ))}
      {extraNumberFields.map(({ key }) => (
        <input
          key={key}
          type="number"
          className="input-field"
          style={styles.numInput}
          value={hit[key] ?? ''}
          readOnly={readOnly}
          onChange={(event) => onChange(key, event.target.value)}
          onWheel={blurOnWheel}
        />
      ))}
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  main: {
    flex: '1 1 auto',
    minHeight: 0,
    overflow: 'auto',
    padding: 16,
    display: 'flex',
    justifyContent: 'center',
  },
  list: {
    width: '100%',
    maxWidth: 780,
    display: 'grid',
    gap: 10,
    alignContent: 'start',
  },
  hint: {
    fontSize: 12,
    lineHeight: 1.6,
    color: 'var(--text-muted)',
    margin: 0,
  },
  toolbar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
  },
  toolbarButton: {
    fontSize: 12,
  },
  emptyHint: {
    fontSize: 12,
    color: 'var(--text-muted)',
  },
  moveList: {
    display: 'grid',
    gap: 10,
    // 列数が多く、画面幅によっては表全体が入り切らない（半分画面の100%表示等）。
    // ページ全体をはみ出させて中央寄せの計算がおかしくなり右側が見切れるのではなく、
    // この表の中だけで横スクロールできるようにする（2026-09-28ユーザー指摘）。
    // CSSの仕様上、overflow-x:auto を付けた要素は overflow-y も自動的に
    // auto 扱いになる（片方だけvisibleのままには出来ない）。高さを無制限のままにすると
    // この要素自身は縦方向には実際には一切スクロールしない（中身がそのまま入り切る）ため、
    // 見出し行のposition:stickyの基準がこの要素になってしまい、ページを縦スクロールしても
    // 見出しが追従しなくなる（2026-09-28に横スクロール対応した際の副作用。ユーザー指摘で
    // 発覚・2026-09-29修正）。そのためmaxHeightで明示的に高さを制限し、この表自体が
    // 縦にも実際にスクロールするようにすることで、見出し行が縦スクロール中も追従しつつ、
    // 横スクロール時はデータ行と一緒に動く、という両立を実現する
    maxHeight: '65vh',
    overflowY: 'auto',
    overflowX: 'auto',
  },
  moveBlock: {
    display: 'grid',
    gap: 4,
  },
  moveHeaderRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  nameCell: {
    fontSize: 12,
    fontWeight: 700,
    color: 'var(--text-secondary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  multiHitLabel: {
    flex: '0 0 auto',
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    color: 'var(--text-muted)',
    whiteSpace: 'nowrap',
  },
  // 「特定の技の後でないと出せない」技（requiredPrecedingMoveName）の技名横に出す注記
  // （例:「追撃（大義の巨腕の後に）」。技名（nameCell）より目立ってはいけないため、
  // 同じ見た目にする（2026-10-29ユーザー指摘：必殺技の名称と同等かそれ以下であるべき）
  precedingMoveHint: {
    flex: '0 0 auto',
    fontSize: 12,
    fontWeight: 700,
    color: 'var(--text-secondary)',
    whiteSpace: 'nowrap',
  },
  commandPreviewButton: {
    flex: '0 0 auto',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    padding: '2px 8px',
    letterSpacing: 1,
    whiteSpace: 'nowrap',
  },
  // 技名横の方向矢印。主張が弱いという指摘を受け、太字・大きめ・明るい色にする
  // （2026-10-27ユーザー指摘）
  commandArrow: {
    fontSize: 22,
    fontWeight: 900,
    color: 'var(--text-primary)',
    lineHeight: 1,
  },
  commandEditorBlock: {
    padding: '6px 8px',
    marginBottom: 4,
    borderRadius: 6,
    background: 'var(--bg-elevated)',
  },
  cancelRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  cancelRowLabel: {
    fontSize: 10,
    fontWeight: 800,
    color: 'var(--text-muted)',
    marginRight: 2,
  },
  cancelPill: {
    height: 20,
    padding: '0 8px',
    borderRadius: 999,
    border: '1.5px solid var(--border)',
    fontSize: 11,
    fontWeight: 700,
    lineHeight: 1,
  },
  hitsBlock: {
    display: 'grid',
    gap: 4,
    paddingLeft: 10,
    borderLeft: '2px solid var(--border)',
  },
  hitBlock: {
    display: 'grid',
    gap: 2,
  },
  hitRow: {
    display: 'grid',
    gridTemplateColumns: '54px 84px minmax(120px, 1fr) repeat(4, 84px) 20px',
    gap: 6,
    alignItems: 'center',
  },
  // 見出し行。下にスクロールしてもその技セクション（通常技・必殺技など、MoveStatsTable
  // 1個分＝moveList）の中に留まる間だけ追従する。position:stickyは自分の親要素（moveList）
  // の範囲を超えては留まれない性質があるため、セクションをまたいだ瞬間に自然に手放され、
  // 次のセクション自身の見出し行に引き継がれる（JS不要。2026-08-27ユーザー指定）。
  // ↑を実際に機能させるにはmoveList自身が縦方向にスクロールする必要がある
  // （styles.moveListのmaxHeight/overflowYのコメント参照）
  headerRow: {
    position: 'sticky',
    top: 0,
    zIndex: 5,
    background: 'var(--bg-elevated)',
    paddingTop: 4,
    paddingBottom: 4,
  },
  hitLabelCell: {
    fontSize: 10,
    fontWeight: 800,
    color: 'var(--text-muted)',
  },
  hitRemoveCell: {
    display: 'flex',
    justifyContent: 'center',
  },
  hitRemoveButton: {
    width: 18,
    height: 18,
    borderRadius: '50%',
    border: '1px solid var(--border)',
    background: 'var(--bg-elevated)',
    color: 'var(--text-muted)',
    fontSize: 10,
    lineHeight: 1,
    cursor: 'pointer',
  },
  addHitButton: {
    justifySelf: 'start',
    fontSize: 11,
    padding: '4px 10px',
  },
  numHeaderCell: {
    fontSize: 12,
    fontWeight: 800,
    color: 'var(--text-secondary)',
    textAlign: 'center',
  },
  // 補正列だけ見出しの文字色を変えて、キャンセル行を挟んでも列の位置が分かりやすいように
  // する（2026-10-20ユーザー指摘：グリッド状になっていないため補正列と気づきにくい。
  // 見出し自体は背景色ではなく文字色だけ変える）
  modHeaderCell: {
    fontSize: 12,
    fontWeight: 800,
    color: 'var(--accent-teal-text)',
    textAlign: 'left',
  },
  modInput: {
    width: '100%',
    boxSizing: 'border-box',
    fontSize: 12,
    padding: '5px 6px',
    background: 'var(--accent-teal-bg)',
  },
  // 1段目以外の欄に「始動補正」を書いても計算に反映されないことを視覚的に警告する
  // （2026-08-27ユーザー指定）
  modInputWarning: {
    borderColor: 'var(--accent-amber-border)',
    background: 'var(--accent-amber-bg)',
  },
  numInput: {
    width: '100%',
    boxSizing: 'border-box',
    fontSize: 12,
    padding: '5px 6px',
    textAlign: 'center',
  },
};
