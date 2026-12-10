// src/components/combo/MoveNamePicker.tsx
// 技名の選択UI。
//
// 通常技（地上技・空中技）・共通システムは全キャラ共通の固定ボタン（クリックのみで選択完了）。
// 特殊技はキャラ固有のため自由入力で登録するが、コンパクトにするため独立したカテゴリにはせず
// 「通常技」セクションの中にそのまま内蔵する。必殺技も同様にキャラ固有で自由入力登録。
// 登録したものはボタンとして次回以降も再利用できる（Character.moveList に保存・削除で管理）。
// SAはSA1〜3の固定枠だが、名前はキャラごとに直接編集できる。
// 「歩き」は方向とフレーム数を組み立てる複合ウィジェット。
//
// 必殺技のみ「呼び名」（木のノード上の表示用の短い名前）を任意で登録できる。ドロワーの
// この選択UI自体は常に正式名称で表示し、選んだ瞬間に正式名称・呼び名の両方を onChange へ渡す
// （呼び名が無ければ木のノードは正式名称のまま表示される。詳細はMoveNodeCircle.tsx参照）。
//
// 技は結局1つしか選ばないため、カテゴリは初期状態ではすべて閉じておき
// （現在値が属するカテゴリだけ自動で開く）、AccordionSectionで開閉させる。

import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useAppStore } from '../../store';
import type { MoveDefinition, MoveStrength } from '../../types';
import { NORMAL_MOVE_NAMES, SYSTEM_MOVE_NAMES } from '../../data/commonMoves';
import { canConfigureMoveDefinitionsLocally } from '../../utils/localEditAccess';
import AccordionSection from '../AccordionSection';
import { PencilIcon } from '../icons/PencilIcon';
import { CommandEditor } from './CommandEditor';

type SectionKey = 'normal' | 'special' | 'superArt' | 'system';

type Props = {
  characterId: string;
  value: string;
  // displayName は必殺技を選んだ時のみ渡ってくる（呼び名が登録されている場合）。
  // finishingSpecialVariant は「常にコンボの締めで使う」設定のSA(finishesComboOnSelect)の
  // 特殊性能を選んだ時のみ渡ってくる。呼び出し側はこれを選択中/新規追加ノードの
  // branchStats.finishingSpecialVariantへ反映する（SideDrawerPanel参照）
  onChange: (name: string, displayName?: string, finishingSpecialVariant?: string) => void;
  // このピッカーで選んだ技が繋がる先の「直前のノード」の技名（解決済みの文字列。例:「強波動拳」）。
  // 未指定（新しい木のroot等、直前のノードが無い場合）はundefined。「特定の技の直後にしか
  // 出せない派生技」（requiredPrecedingMoveName）が直前の技と一致しない場合、その必殺技は
  // 選べないようにする（誤って派生技だけを単体で置いてしまう登録ミスを防ぐ。2026-09-17ユーザー要望）
  precedingMoveName?: string;
  // 選択中/新規追加ノードのbranchStats.finishingSpecialVariant（あれば）。「常にコンボの締めで
  // 使う」（finishesComboOnSelect）設定の必殺技は、技名に特殊性能を焼き込まずbranchStats側で
  // 持つため、value文字列からは今どの特殊性能が選ばれているか判別できない。この値を渡すことで
  // 「特殊性能」欄のハイライトを正しく表示する（2026-09-30ユーザー要望：メダルLvのような
  // 「同じ技名のまま、枝の末端で切り替えたい」特殊性能をSA以外の必殺技にも対応させる）
  activeFinishingSpecialVariant?: string;
};

function computeInitialOpenSections(
  value: string,
  moveList: MoveDefinition[],
): Record<SectionKey, boolean> {
  const initial: Record<SectionKey, boolean> = {
    normal: false,
    special: false,
    superArt: false,
    system: false,
  };

  if (!value) return initial;

  if (NORMAL_MOVE_NAMES.includes(value)) return { ...initial, normal: true };
  if (SYSTEM_MOVE_NAMES.includes(value) || value.includes('歩き')) {
    return { ...initial, system: true };
  }

  const matchedMove = moveList.find((move) => move.name === value);
  if (matchedMove) {
    // 特殊技(unique)は「通常技」セクションに内蔵しているため、通常技を開く
    if (matchedMove.category === 'unique') return { ...initial, normal: true };
    if (matchedMove.category === 'special') return { ...initial, special: true };
    if (matchedMove.category === 'superArt') return { ...initial, superArt: true };
  }

  return initial;
}

export function MoveNamePicker({
  characterId,
  value,
  onChange,
  precedingMoveName,
  activeFinishingSpecialVariant,
}: Props) {
  const moveList = useAppStore(
    (state) => state.characters.find((character) => character.id === characterId)?.moveList ?? [],
  );

  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>(() =>
    computeInitialOpenSections(value, moveList),
  );
  // 「歩き」ピルを押した時だけ詳細（方向・フレーム範囲）を開く。現在値が既に歩き系なら
  // 最初から開いておく（2026-08-28ユーザー指定：他の技と同じくピルを押してから詳細を登録する形にする）
  const [isWalkOpen, setIsWalkOpen] = useState(() => value.includes('歩き'));

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const uniqueMoves = moveList.filter((move) => move.category === 'unique');
  const specialMoves = moveList.filter((move) => move.category === 'special');
  const superArtMoves = moveList.filter((move) => move.category === 'superArt');

  // 「複数選択で束ねる」モード。SAの「SA1/SA2/SA3」束ね登録（SuperArtGroupBody参照）と
  // 同じ「/」区切りの仕組みを、カテゴリを問わずどの技にも使えるようにする（分岐させる
  // ほどではないが選択の猶予がある行動を1つのノードにまとめたい、という要望）。ONの間は
  // 選んでもすぐには確定せず下の一覧に積み、「束ねて確定」を押した時に初めて「/」区切りの
  // 1つの技名としてonChangeへ渡す（2026-11-05ユーザー要望）
  const [isBundleMode, setIsBundleMode] = useState(false);
  const [bundleDraft, setBundleDraft] = useState<string[]>([]);
  const effectiveOnChange = isBundleMode
    ? (name: string) => {
        setBundleDraft((prev) => (prev.includes(name) ? prev : [...prev, name]));
      }
    : onChange;

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'grid', gap: 6 }}>
        <label style={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={isBundleMode}
            onChange={(event) => {
              setIsBundleMode(event.target.checked);
              setBundleDraft([]);
            }}
          />
          複数の選択を一つの表記に束ねる
        </label>
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          ※性能が同じ、またはどちらも置き攻め不可の場合のみ推奨
        </div>

        {isBundleMode && (
          <div style={{ display: 'grid', gap: 6, padding: 8, borderRadius: 8, border: '1px dashed var(--border)' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              下の一覧から続けて選べます。選んだ行動:
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {bundleDraft.length === 0 ? (
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>まだ選ばれていません</span>
              ) : (
                bundleDraft.map((name, index) => (
                  <div key={`${name}-${index}`} style={styles.managedPillWrapper}>
                    <MovePill label={name} active onClick={() => {}} />
                    <button
                      type="button"
                      title="この行動を外す"
                      style={styles.removeButton}
                      onClick={() => setBundleDraft((prev) => prev.filter((_, i) => i !== index))}
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
            <button
              type="button"
              className="btn-primary"
              disabled={bundleDraft.length < 2}
              onClick={() => {
                onChange(bundleDraft.join('/'));
                setBundleDraft([]);
                setIsBundleMode(false);
              }}
            >
              この{bundleDraft.length}件を束ねて確定
            </button>
          </div>
        )}
      </div>

      <AccordionSection
        title="通常技"
        icon="👊"
        count={NORMAL_MOVE_NAMES.length + uniqueMoves.length}
        isOpen={openSections.normal}
        onToggle={() => toggleSection('normal')}
      >
        <div style={styles.buttonRow}>
          {NORMAL_MOVE_NAMES.map((name) => (
            <MovePill key={name} label={name} active={value === name} onClick={() => effectiveOnChange(name)} />
          ))}
        </div>

        <div style={styles.walkBox}>
          <div style={styles.walkTitle}>特殊技（キャラ固有）</div>
          <CharacterMoveGroupBody
            title="特殊技"
            characterId={characterId}
            moves={uniqueMoves}
            value={value}
            onChange={effectiveOnChange}
          />
        </div>
      </AccordionSection>

      <AccordionSection
        title="必殺技（キャラ固有）"
        icon="🔥"
        count={specialMoves.length}
        isOpen={openSections.special}
        onToggle={() => toggleSection('special')}
      >
        <SpecialMoveGroupBody
          characterId={characterId}
          moves={specialMoves}
          value={value}
          onChange={effectiveOnChange}
          precedingMoveName={precedingMoveName}
          activeFinishingSpecialVariant={activeFinishingSpecialVariant}
        />
      </AccordionSection>

      <AccordionSection
        title="SA（キャラ固有・名前入力可）"
        icon="⚡"
        count={superArtMoves.length}
        isOpen={openSections.superArt}
        onToggle={() => toggleSection('superArt')}
      >
        <SuperArtGroupBody
          characterId={characterId}
          moves={superArtMoves}
          value={value}
          onChange={effectiveOnChange}
        />
      </AccordionSection>

      <AccordionSection
        title="共通システム"
        icon="⚙️"
        count={SYSTEM_MOVE_NAMES.length}
        isOpen={openSections.system}
        onToggle={() => toggleSection('system')}
      >
        <div style={styles.buttonRow}>
          {SYSTEM_MOVE_NAMES.map((name) => (
            <MovePill key={name} label={name} active={value === name} onClick={() => effectiveOnChange(name)} />
          ))}
          <MovePill
            label="歩き"
            active={value.includes('歩き')}
            pending={isWalkOpen && !value.includes('歩き')}
            onClick={() => setIsWalkOpen((open) => !open)}
          />
        </div>
        {isWalkOpen && <WalkPicker value={value} onChange={effectiveOnChange} />}
      </AccordionSection>
    </div>
  );
}

function CharacterMoveGroupBody({
  title,
  characterId,
  moves,
  value,
  onChange,
}: {
  title: string;
  characterId: string;
  moves: MoveDefinition[];
  value: string;
  onChange: (name: string) => void;
}) {
  const addMoveDefinition = useAppStore((state) => state.addMoveDefinition);
  const deleteMoveDefinition = useAppStore((state) => state.deleteMoveDefinition);
  const renameMoveDefinition = useAppStore((state) => state.renameMoveDefinition);
  const [draftName, setDraftName] = useState('');
  // 技名を間違えて登録した場合に削除→再登録せずに直せるようにする編集欄。公開中のWebでは
  // 隠す（canConfigureMoveDefinitionsLocally参照。普段コンボを組むだけの利用者には不要なため）
  const [editingMoveId, setEditingMoveId] = useState<string | null>(null);

  const handleAdd = () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;

    addMoveDefinition(characterId, 'unique', trimmed);
    onChange(trimmed);
    setDraftName('');
  };

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {moves.length > 0 && (
        <div style={styles.buttonRow}>
          {moves.map((move) =>
            editingMoveId === move.id ? (
              <input
                key={move.id}
                type="text"
                className="input-field"
                autoFocus
                style={styles.addInput}
                value={move.name}
                onChange={(event) => renameMoveDefinition(characterId, move.id, event.target.value)}
                onBlur={() => setEditingMoveId(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === 'Escape') setEditingMoveId(null);
                }}
              />
            ) : (
              <div key={move.id} style={styles.managedPillWrapper}>
                <MovePill
                  label={move.name}
                  active={value === move.name}
                  onClick={() => onChange(move.name)}
                />
                {canConfigureMoveDefinitionsLocally() && (
                  <button
                    type="button"
                    title="技名を変更（登録済みのコンボ木にも反映されます）"
                    style={styles.removeButton}
                    onClick={() => setEditingMoveId(move.id)}
                  >
                    <PencilIcon size={9} />
                  </button>
                )}
                <button
                  type="button"
                  title="この技を削除"
                  style={styles.removeButton}
                  onClick={() => {
                    const ok = window.confirm(`「${move.name}」を削除しますか？`);
                    if (ok) deleteMoveDefinition(characterId, move.id);
                  }}
                >
                  ×
                </button>
              </div>
            ),
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 6 }}>
        <input
          type="text"
          className="input-field"
          style={styles.addInput}
          placeholder={`新しい${title}を登録...`}
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') handleAdd();
          }}
        />
        <button
          type="button"
          className="btn-ghost"
          style={styles.addButton}
          onClick={handleAdd}
          disabled={!draftName.trim()}
        >
          登録
        </button>
      </div>
    </div>
  );
}

const SPECIAL_MOVE_STRENGTHS: MoveStrength[] = ['弱', '中', '強', 'OD'];
// コマンド表示のアイコン色選択専用。ODは単色アイコンでは意味が伝わらず、ButtonIcon側でも
// 「指定なし」と同じモノクロ扱いになるため選択肢に出さない（2026-11-01ユーザー指摘）
const ICON_COLOR_STRENGTHS: MoveStrength[] = ['弱', '中', '強'];

/**
 * strengthModeに応じて、「強度選択」欄に並べる選択肢（表示ラベルと技名に埋め込む接頭辞）を返す。
 * 'level'は強度という概念自体が無いのでnull（代わりにparseFlatSpecialMoveValue/選択肢UIを使う）
 */
function getStrengthOptions(move: MoveDefinition): { label: string; prefix: string }[] | null {
  switch (move.strengthMode) {
    case 'level':
      return null;
    case 'none':
      return [{ label: '選択', prefix: '' }];
    case 'normalOd':
      return [
        { label: '無印', prefix: '' },
        { label: 'OD', prefix: 'OD' },
      ];
    case 'fixed':
      // fixedStrength未設定（登録途中）の間は選べる強度が無い＝未確定のまま
      return move.fixedStrength ? [{ label: move.fixedStrength, prefix: move.fixedStrength }] : [];
    default:
      return SPECIAL_MOVE_STRENGTHS.map((strength) => ({ label: strength, prefix: strength }));
  }
}

/**
 * valueが `${強度接頭辞}${技名}` または `${強度接頭辞}${技名}(特殊性能)` のどちらの形かを、
 * その技のstrengthModeに応じた選択肢（getStrengthOptions参照）から判定する。
 * ストック・同時押しなど、強度だけでは技の状態を表現しきれない技（hasSpecialVariant参照）は
 * 後者の形で選んだ特殊性能を保持する
 */
function parseSpecialMoveValue(
  value: string,
  move: MoveDefinition,
): { strength: string; subLevel: string | null } | null {
  const options = getStrengthOptions(move);
  if (!options) return null;
  for (const { prefix: strengthPrefix } of options) {
    const prefix = `${strengthPrefix}${move.name}`;
    if (value === prefix) return { strength: strengthPrefix, subLevel: null };
    if (value.startsWith(`${prefix}(`) && value.endsWith(')')) {
      return { strength: strengthPrefix, subLevel: value.slice(prefix.length + 1, -1) };
    }
  }
  return null;
}

/**
 * strengthMode==='level'な技（強度ではなくレベルで区別する技）用に、valueが `${技名}` または
 * `${技名}(特殊性能)` のどちらの形かを判定する（SA(superArt)の判定と同じ考え方）
 */
function parseFlatSpecialMoveValue(value: string, moveName: string): { subLevel: string | null } | null {
  if (value === moveName) return { subLevel: null };
  if (value.startsWith(`${moveName}(`) && value.endsWith(')')) {
    return { subLevel: value.slice(moveName.length + 1, -1) };
  }
  return null;
}

/**
 * 解決済みの技名文字列（例:「強波動拳」「SA1(Lv. 1)」）が、movesの中のどのMoveDefinitionの
 * ものか・何強度だったかを判定する（特殊性能は問わず、素のMoveDefinition単位で照合する）。
 * requiredPrecedingMoveName/requiredPrecedingMoveStrength（直前の技の制約）の判定に使う。
 * strengthはstrengthMode==='level'（強度という概念が無い技）ならnull、それ以外は
 * プレフィックス文字列（''=無印/強度なし、'弱'/'中'/'強'/'OD'）。該当が無ければnull
 */
function resolveMoveDefinitionForResolvedName(
  resolvedName: string,
  moves: MoveDefinition[],
): { move: MoveDefinition; strength: string | null } | null {
  for (const move of moves) {
    if (move.strengthMode === 'level') {
      if (parseFlatSpecialMoveValue(resolvedName, move.name)) return { move, strength: null };
      continue;
    }
    const parsed = parseSpecialMoveValue(resolvedName, move);
    if (parsed) return { move, strength: parsed.strength };
  }
  return null;
}

function SpecialMoveGroupBody({
  characterId,
  moves,
  value,
  onChange,
  precedingMoveName,
  activeFinishingSpecialVariant,
}: {
  characterId: string;
  moves: MoveDefinition[];
  value: string;
  onChange: (name: string, displayName?: string, finishingSpecialVariant?: string) => void;
  precedingMoveName?: string;
  activeFinishingSpecialVariant?: string;
}) {
  const addMoveDefinition = useAppStore((state) => state.addMoveDefinition);
  const deleteMoveDefinition = useAppStore((state) => state.deleteMoveDefinition);
  const renameMoveDefinition = useAppStore((state) => state.renameMoveDefinition);
  const setMoveDefinitionShortName = useAppStore((state) => state.setMoveDefinitionShortName);
  const setMoveDefinitionHasSpecialVariant = useAppStore(
    (state) => state.setMoveDefinitionHasSpecialVariant,
  );
  const setMoveDefinitionSpecialVariantsForStrength = useAppStore(
    (state) => state.setMoveDefinitionSpecialVariantsForStrength,
  );
  const setMoveDefinitionSpecialVariantOptions = useAppStore(
    (state) => state.setMoveDefinitionSpecialVariantOptions,
  );
  const setMoveDefinitionStrengthMode = useAppStore((state) => state.setMoveDefinitionStrengthMode);
  const setMoveDefinitionFixedStrength = useAppStore((state) => state.setMoveDefinitionFixedStrength);
  const setMoveDefinitionRequiredPrecedingMoveName = useAppStore(
    (state) => state.setMoveDefinitionRequiredPrecedingMoveName,
  );
  const setMoveDefinitionRequiredPrecedingMoveStrength = useAppStore(
    (state) => state.setMoveDefinitionRequiredPrecedingMoveStrength,
  );
  const setMoveDefinitionExcludesPrecedingMoveFromDamage = useAppStore(
    (state) => state.setMoveDefinitionExcludesPrecedingMoveFromDamage,
  );
  const setMoveDefinitionSpecialVariantButtonStrength = useAppStore(
    (state) => state.setMoveDefinitionSpecialVariantButtonStrength,
  );
  const setMoveDefinitionCommand = useAppStore((state) => state.setMoveDefinitionCommand);
  const setMoveDefinitionFinishesComboOnSelect = useAppStore(
    (state) => state.setMoveDefinitionFinishesComboOnSelect,
  );
  const [draftName, setDraftName] = useState('');
  const [draftShortName, setDraftShortName] = useState('');
  // 「強度モード」「特殊性能」は普段あまり触らない項目のため、常に開いて見せると縦に
  // 長くなり冗長に感じられていた。畳んだ状態から始め、必要な時だけクリックして開く
  // （2026-09-18ユーザー指摘）。「派生技の制約」はローカル限定表示になり、かつ内容も
  // 短くなったため開閉自体を廃止した（2026-09-28ユーザー指摘）
  const [isStrengthModeOpen, setIsStrengthModeOpen] = useState(false);
  const [isSpecialVariantOpen, setIsSpecialVariantOpen] = useState(false);

  // valueがどの技の何強度（＋選んだ特殊性能）に該当するかをまとめて判定する。
  // strengthMode==='level'な技は強度を持たないため、代わりにparseFlatSpecialMoveValueで判定する
  let parsedValue:
    | { move: MoveDefinition; strength: string | null; subLevel: string | null }
    | null = null;
  for (const move of moves) {
    if (move.strengthMode === 'level') {
      const parsed = parseFlatSpecialMoveValue(value, move.name);
      if (parsed) {
        parsedValue = { move, strength: null, subLevel: parsed.subLevel };
        break;
      }
      continue;
    }
    const parsed = parseSpecialMoveValue(value, move);
    if (parsed) {
      parsedValue = { move, ...parsed };
      break;
    }
  }
  const currentStrength = parsedValue?.strength ?? null;
  // 「value と完全に一致していて本当に確定している技」かどうか。他カテゴリと違い必殺技は
  // 技→強度の2段階選択なので、pickingMoveId（＝今どの技の強度パネルを開いているか）とは
  // 分けて判定する。こうしないと「通常技のPを押した後も必殺技側が選択されっぱなしに見える」
  // という不具合（＝どのカテゴリでも同時に1つしか選ばれていないように見せたい）が起きる
  const isMoveConfirmed = (move: MoveDefinition) => parsedValue?.move.id === move.id;
  const selectedMove = parsedValue?.move ?? null;
  const [pickingMoveId, setPickingMoveId] = useState<string | null>(selectedMove?.id ?? null);
  const pickingMove = moves.find((move) => move.id === pickingMoveId) ?? null;
  // valueが今開いている技のものであれば、その強度・特殊性能の選択状態を復元する
  const pickingMoveMatch = pickingMove && parsedValue?.move.id === pickingMove.id ? parsedValue : null;

  // 直前のノードの技名（precedingMoveName）がどのMoveDefinition・何強度に該当するか
  // （特殊性能は問わない）。「特定の技の直後にしか出せない派生技」
  // （requiredPrecedingMoveName/requiredPrecedingMoveStrength）の判定に使う
  const precedingMatch = precedingMoveName
    ? resolveMoveDefinitionForResolvedName(precedingMoveName, moves)
    : null;
  const precedingMove = precedingMatch?.move ?? null;
  const isBlockedByPrecedingMove = (move: MoveDefinition) => {
    if (!move.requiredPrecedingMoveName) return false;
    if (move.requiredPrecedingMoveName !== precedingMove?.name) return true;
    // requiredPrecedingMoveStrength未設定なら強度は問わない（従来通り）
    if (!move.requiredPrecedingMoveStrength) return false;
    return move.requiredPrecedingMoveStrength !== precedingMatch?.strength;
  };

  const handlePickMove = (move: MoveDefinition) => {
    if (isBlockedByPrecedingMove(move)) return;

    const wasPicked = pickingMoveId === move.id;
    setPickingMoveId(wasPicked ? null : move.id);

    // strengthMode==='none'（強度が存在しない技）は選ぶ強度が無いため、他カテゴリと同じく
    // 一覧のピルを押した時点で即確定する（下のパネルは呼び名編集等のためだけに開く）
    if (!wasPicked && move.strengthMode === 'none') {
      onChange(move.name, move.shortName);
      return;
    }

    // strengthMode==='fixed'（弱/中/強/ODのうち1つでしか出せない技）も同様に、
    // 選べる強度が実質1つしかないため即確定する（fixedStrength未設定の間は
    // 確定しようがないため、下のパネルを開いて設定を促す）
    if (!wasPicked && move.strengthMode === 'fixed' && move.fixedStrength) {
      onChange(
        `${move.fixedStrength}${move.name}`,
        move.shortName ? `${move.fixedStrength}${move.shortName}` : undefined,
      );
      return;
    }

    // 他のカテゴリ（通常技・特殊技・SA）は1クリックで選択が確定するのに対し、必殺技だけ
    // 「技を選ぶ→強度を選ぶ」の2手が必要で「反応しない」ように感じられていた。
    // すでに強度（強度モードによっては空文字＝無印、の場合もある）が決まっている状態で
    // 別の技に切り替える場合は、切り替え先の技でもその強度が選べる時に限り即座に確定する
    // （strengthModeが技ごとに異なるため、切り替え先が対応していない強度は無視する）
    if (!wasPicked && currentStrength !== null) {
      const options = getStrengthOptions(move);
      if (options?.some((option) => option.prefix === currentStrength)) {
        onChange(
          `${currentStrength}${move.name}`,
          move.shortName ? `${currentStrength}${move.shortName}` : undefined,
        );
      }
    }
  };

  const handleAdd = () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;

    const newId = addMoveDefinition(characterId, 'special', trimmed, draftShortName);
    setDraftName('');
    setDraftShortName('');
    setPickingMoveId(newId);
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <fieldset style={styles.fieldset}>
        <legend style={styles.legend}>必殺技を選択</legend>
        {moves.length > 0 ? (
          <div style={styles.buttonRow}>
            {moves.map((move) => (
              <div key={move.id} style={styles.managedPillWrapper}>
                <MovePill
                  label={move.name}
                  active={isMoveConfirmed(move)}
                  pending={pickingMoveId === move.id && !isMoveConfirmed(move)}
                  disabled={isBlockedByPrecedingMove(move)}
                  title={
                    isBlockedByPrecedingMove(move)
                      ? `「${move.requiredPrecedingMoveStrength ?? ''}${move.requiredPrecedingMoveName}」の直後でないと選べません`
                      : undefined
                  }
                  onClick={() => handlePickMove(move)}
                />
                <button
                  type="button"
                  title="この技を削除"
                  style={styles.removeButton}
                  onClick={() => {
                    const ok = window.confirm(`「${move.name}」を削除しますか？`);
                    if (!ok) return;
                    deleteMoveDefinition(characterId, move.id);
                    if (pickingMoveId === move.id) setPickingMoveId(null);
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p style={styles.emptyHint}>まだ必殺技が登録されていません。下から登録してください。</p>
        )}
      </fieldset>

      {pickingMove && (
        <>
          {pickingMove.strengthMode !== 'level' &&
            pickingMove.strengthMode !== 'none' &&
            pickingMove.strengthMode !== 'fixed' && (
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>強度選択</legend>
              <div style={styles.buttonRow}>
                {(getStrengthOptions(pickingMove) ?? []).map(({ label, prefix }) => (
                  <MovePill
                    key={prefix}
                    label={label}
                    active={pickingMoveMatch?.strength === prefix}
                    onClick={() =>
                      onChange(
                        `${prefix}${pickingMove.name}`,
                        pickingMove.shortName ? `${prefix}${pickingMove.shortName}` : undefined,
                      )
                    }
                  />
                ))}
              </div>
            </fieldset>
          )}

          {pickingMove.strengthMode !== 'level' && (
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>呼び名（木のノード上の表示用・省略可・「｜」で改行）</legend>
              <input
                type="text"
                className="input-field"
                style={styles.addInput}
                placeholder={`例: ${pickingMove.name}｜Lv.1（改行したい位置に｜）`}
                value={pickingMove.shortName ?? ''}
                onChange={(event) =>
                  setMoveDefinitionShortName(characterId, pickingMove.id, event.target.value)
                }
              />
            </fieldset>
          )}

          {canConfigureMoveDefinitionsLocally() && (
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>技名（登録済みのコンボ木・派生技の制約にも反映されます）</legend>
              <input
                type="text"
                className="input-field"
                style={styles.addInput}
                value={pickingMove.name}
                onChange={(event) => renameMoveDefinition(characterId, pickingMove.id, event.target.value)}
              />
            </fieldset>
          )}

          {canConfigureMoveDefinitionsLocally() && (
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>コマンド（「コマンド表示」機能用・準備中）</legend>
              <CommandEditor
                command={pickingMove.command}
                onChange={(command) => setMoveDefinitionCommand(characterId, pickingMove.id, command)}
              />
            </fieldset>
          )}

          {canConfigureMoveDefinitionsLocally() && (
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>派生技の制約（追加入力など）</legend>
              <select
                className="input-field"
                style={styles.addInput}
                value={pickingMove.requiredPrecedingMoveName ?? ''}
                onChange={(event) =>
                  setMoveDefinitionRequiredPrecedingMoveName(
                    characterId,
                    pickingMove.id,
                    event.target.value || undefined,
                  )
                }
              >
                <option value="">（制約なし）</option>
                {moves
                  .filter((move) => move.id !== pickingMove.id)
                  .map((move) => (
                    <option key={move.id} value={move.name}>
                      {move.name}
                    </option>
                  ))}
              </select>
              {pickingMove.requiredPrecedingMoveName && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    直前の技に求める強度（任意。例: OD版の後にしか出せない技）:
                  </span>
                  <MovePill
                    label="指定なし"
                    active={!pickingMove.requiredPrecedingMoveStrength}
                    onClick={() =>
                      setMoveDefinitionRequiredPrecedingMoveStrength(characterId, pickingMove.id, undefined)
                    }
                  />
                  {SPECIAL_MOVE_STRENGTHS.map((strength) => (
                    <MovePill
                      key={strength}
                      label={strength}
                      active={pickingMove.requiredPrecedingMoveStrength === strength}
                      onClick={() =>
                        setMoveDefinitionRequiredPrecedingMoveStrength(characterId, pickingMove.id, strength)
                      }
                    />
                  ))}
                </div>
              )}
              {pickingMove.requiredPrecedingMoveName && (
                <label
                  style={{ ...styles.checkboxLabel, marginTop: 6 }}
                  title="オンにすると、直前の技（上で選んだ技）は実戦では当てていない/派生のためだけに経由する技とみなし、ダメージ・Dゲージ・SAゲージの自動計算から直前ノードぶんを自動的に除外する（マノンのメダル切り替えのように、直前の技自体は別ヒットとして数えるべきでない技の場合に使う。空振り属性を手動で付けなくてよくなる）"
                >
                  <input
                    type="checkbox"
                    checked={pickingMove.excludesPrecedingMoveFromDamage ?? false}
                    onChange={(event) =>
                      setMoveDefinitionExcludesPrecedingMoveFromDamage(
                        characterId,
                        pickingMove.id,
                        event.target.checked,
                      )
                    }
                  />
                  直前の技は経由のためだけで、ダメージ・ゲージ計算に含めない
                </label>
              )}
            </fieldset>
          )}

          {canConfigureMoveDefinitionsLocally() && (
            <AccordionSection
              title="強度モード"
              icon="🎚️"
              count={pickingMove.strengthMode ? 1 : 0}
              isOpen={isStrengthModeOpen}
              onToggle={() => setIsStrengthModeOpen((open) => !open)}
            >
              <div style={{ display: 'grid', gap: 6 }}>
                <label style={styles.checkboxLabel}>
                  <input
                    type="radio"
                    name={`strength-mode-${pickingMove.id}`}
                    checked={!pickingMove.strengthMode}
                    onChange={() => setMoveDefinitionStrengthMode(characterId, pickingMove.id, undefined)}
                  />
                  弱・中・強・OD（通常の4強度）
                </label>
                <label style={styles.checkboxLabel}>
                  <input
                    type="radio"
                    name={`strength-mode-${pickingMove.id}`}
                    checked={pickingMove.strengthMode === 'none'}
                    onChange={() => setMoveDefinitionStrengthMode(characterId, pickingMove.id, 'none')}
                  />
                  強度が存在しない技
                </label>
                <label style={styles.checkboxLabel}>
                  <input
                    type="radio"
                    name={`strength-mode-${pickingMove.id}`}
                    checked={pickingMove.strengthMode === 'normalOd'}
                    onChange={() => setMoveDefinitionStrengthMode(characterId, pickingMove.id, 'normalOd')}
                  />
                  強度が「無印」とODしかない技
                </label>
                <label style={styles.checkboxLabel}>
                  <input
                    type="radio"
                    name={`strength-mode-${pickingMove.id}`}
                    checked={pickingMove.strengthMode === 'level'}
                    onChange={() => setMoveDefinitionStrengthMode(characterId, pickingMove.id, 'level')}
                  />
                  強度ではなく、レベルで区別する技
                </label>
                <label style={styles.checkboxLabel}>
                  <input
                    type="radio"
                    name={`strength-mode-${pickingMove.id}`}
                    checked={pickingMove.strengthMode === 'fixed'}
                    onChange={() => setMoveDefinitionStrengthMode(characterId, pickingMove.id, 'fixed')}
                  />
                  弱・中・強・ODのうち1つでしか出せない技（例: 強キックでしか出ない技）
                </label>
                {pickingMove.strengthMode === 'fixed' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 22 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>出せる強度:</span>
                    <div style={styles.buttonRow}>
                      {SPECIAL_MOVE_STRENGTHS.map((strength) => (
                        <MovePill
                          key={strength}
                          label={strength}
                          active={pickingMove.fixedStrength === strength}
                          onClick={() =>
                            setMoveDefinitionFixedStrength(characterId, pickingMove.id, strength)
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </AccordionSection>
          )}

          {pickingMove.strengthMode === 'level' && (
            <fieldset style={styles.fieldset}>
              <legend style={styles.legend}>選択肢</legend>
              <SpecialVariantRegistration
                options={pickingMove.specialVariantOptions ?? []}
                activeVariant={pickingMoveMatch?.subLevel ?? null}
                onSelectVariant={(variant) => onChange(`${pickingMove.name}(${variant})`, variant)}
                onOptionsChange={(next) =>
                  setMoveDefinitionSpecialVariantOptions(characterId, pickingMove.id, next)
                }
                canManage={canConfigureMoveDefinitionsLocally()}
              />
            </fieldset>
          )}

          {canConfigureMoveDefinitionsLocally() && !pickingMove.strengthMode && (
            <label style={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={pickingMove.hasSpecialVariant ?? false}
                onChange={(event) =>
                  setMoveDefinitionHasSpecialVariant(characterId, pickingMove.id, event.target.checked)
                }
              />
              特殊性能あり
            </label>
          )}

          {!pickingMove.strengthMode && pickingMove.hasSpecialVariant && (
            <AccordionSection
              title="特殊性能"
              icon="✨"
              count={
                pickingMoveMatch?.strength
                  ? (pickingMove.specialVariantsByStrength?.[pickingMoveMatch.strength as MoveStrength]
                      ?.length ?? 0)
                  : 0
              }
              isOpen={isSpecialVariantOpen}
              onToggle={() => setIsSpecialVariantOpen((open) => !open)}
            >
              {canConfigureMoveDefinitionsLocally() && (
                <label
                  style={styles.checkboxLabel}
                  title="オンにすると、特殊性能を選んでも技名（例:「弱ランヴェルセ」）は変えず、実際に選んだ特殊性能はこの枝の末端ノードのコンボ情報欄で保持する。マネージュ・ドレのメダルLvのように、木では同じ技名のまま使い、末端ノードごとに違うレベルを選びたい場合に使う（2026-09-30ユーザー要望）"
                >
                  <input
                    type="checkbox"
                    checked={pickingMove.finishesComboOnSelect ?? false}
                    onChange={(event) =>
                      setMoveDefinitionFinishesComboOnSelect(characterId, pickingMove.id, event.target.checked)
                    }
                  />
                  技名に焼き込まず、末端ノードで切り替える
                </label>
              )}

              {pickingMove.hasSpecialVariant &&
                (() => {
                  const strength = (pickingMoveMatch?.strength ?? null) as MoveStrength | null;
                  if (!strength) {
                    return (
                      <p style={styles.emptyHint}>
                        上の「強度選択」で強度を選ぶと、その強度で使う特殊性能を登録できます（強度ごとに個別に登録します）
                      </p>
                    );
                  }
                  // 「技名に焼き込まず、末端ノードで切り替える」がオンの場合、技名(value)には
                  // 特殊性能が含まれないため、今どれが選ばれているかはvalueから判定できない。
                  // 呼び出し側から渡されるノードのbranchStats.finishingSpecialVariantを見る
                  // （SuperArtGroupBodyと同じ考え方。finishesComboOnSelectがtrueの間だけ）
                  const activeVariant = pickingMove.finishesComboOnSelect
                    ? (activeFinishingSpecialVariant ?? null)
                    : (pickingMoveMatch?.subLevel ?? null);
                  return (
                    <SpecialVariantRegistration
                      options={pickingMove.specialVariantsByStrength?.[strength] ?? []}
                      activeVariant={activeVariant}
                      onSelectVariant={(variant) =>
                        pickingMove.finishesComboOnSelect
                          ? onChange(`${strength}${pickingMove.name}`, pickingMove.shortName, variant)
                          : onChange(`${strength}${pickingMove.name}(${variant})`, variant)
                      }
                      onOptionsChange={(next) =>
                        setMoveDefinitionSpecialVariantsForStrength(characterId, pickingMove.id, strength, next)
                      }
                      canManage={canConfigureMoveDefinitionsLocally()}
                      buttonStrengthOverrides={
                        strength === 'OD' ? pickingMove.specialVariantButtonStrengths : undefined
                      }
                      onButtonStrengthOverrideChange={
                        strength === 'OD'
                          ? (variant, buttonStrength) =>
                              setMoveDefinitionSpecialVariantButtonStrength(
                                characterId,
                                pickingMove.id,
                                variant,
                                buttonStrength,
                              )
                          : undefined
                      }
                    />
                  );
                })()}
            </AccordionSection>
          )}
        </>
      )}

      {canConfigureMoveDefinitionsLocally() && (
      <fieldset style={styles.fieldset}>
        <legend style={styles.legend}>追加登録</legend>
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className="input-field"
              style={styles.addInput}
              placeholder="新しい必殺技を登録...（強度は付けない技名）"
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') handleAdd();
              }}
            />
            <button
              type="button"
              className="btn-ghost"
              style={styles.addButton}
              onClick={handleAdd}
              disabled={!draftName.trim()}
            >
              登録
            </button>
          </div>
          <input
            type="text"
            className="input-field"
            style={styles.addInput}
            placeholder="呼び名（省略可・木のノード上に表示）"
            value={draftShortName}
            onChange={(event) => setDraftShortName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleAdd();
            }}
          />
        </div>
      </fieldset>
      )}
    </div>
  );
}

/**
 * 特殊性能（ストック・同時押しなど）の選択肢を、必殺技の登録と同じ感覚で1件ずつ登録・削除する。
 * ピル自体をクリックすると選択（呼び名として採用）でき、×で削除できる
 * （「特殊性能を選択」欄を別立てにせず、登録欄がそのまま選択欄を兼ねることで省スペース化している）。
 * 選択肢一覧の保存先（SAは技全体で1つ、必殺技は強度ごとに個別）は呼び出し元に任せる
 */
function SpecialVariantRegistration({
  options,
  activeVariant,
  onSelectVariant,
  onOptionsChange,
  canManage = true,
  buttonStrengthOverrides,
  onButtonStrengthOverrideChange,
}: {
  options: string[];
  activeVariant: string | null;
  onSelectVariant: (variant: string) => void;
  onOptionsChange: (next: string[]) => void;
  // falseの間、既存の選択肢（ピル）はそのまま選べるが、新規登録欄と削除ボタンは隠す。
  // 「登録済みの前提でコンボを組むだけ」の公開Web向け（2026-09-28ユーザー要望）
  canManage?: boolean;
  // 選択肢ごとのコマンド表示アイコン色上書き（主にOD強度の選択肢向け。技データ画面で
  // ODなのに選択肢ごとに実際のボタン強度が決まっている技を、別技に分けずアイコンだけ
  // 正しい色にしたい場合に使う。未指定なら上書きUI自体を出さない＝2026-10-29ユーザー要望）
  buttonStrengthOverrides?: Partial<Record<string, MoveStrength>>;
  onButtonStrengthOverrideChange?: (variant: string, buttonStrength: MoveStrength | undefined) => void;
}) {
  const [draftVariant, setDraftVariant] = useState('');

  const handleAdd = () => {
    const trimmed = draftVariant.trim();
    if (!trimmed || options.includes(trimmed)) return;

    onOptionsChange([...options, trimmed]);
    setDraftVariant('');
  };

  const handleRemove = (variant: string) => {
    onOptionsChange(options.filter((option) => option !== variant));
  };

  return (
    <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
      {options.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          {options.map((variant) => (
            <div key={variant} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <div style={styles.managedPillWrapper}>
                <MovePill
                  label={variant}
                  active={activeVariant === variant}
                  onClick={() => onSelectVariant(variant)}
                />
                {canManage && (
                  <button
                    type="button"
                    title="この選択肢を削除"
                    style={styles.removeButton}
                    onClick={() => handleRemove(variant)}
                  >
                    ×
                  </button>
                )}
              </div>
              {canManage && onButtonStrengthOverrideChange && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>アイコン色:</span>
                  <MovePill
                    label="指定なし"
                    active={!buttonStrengthOverrides?.[variant]}
                    onClick={() => onButtonStrengthOverrideChange(variant, undefined)}
                  />
                  {ICON_COLOR_STRENGTHS.map((strength) => (
                    <MovePill
                      key={strength}
                      label={strength}
                      active={buttonStrengthOverrides?.[variant] === strength}
                      onClick={() => onButtonStrengthOverrideChange(variant, strength)}
                    />
                  ))}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {canManage && (
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            className="input-field"
            style={styles.addInput}
            placeholder="新しい特殊性能を登録...（例: ビーム｜Lv.2・改行したい位置に｜）"
            value={draftVariant}
            onChange={(event) => setDraftVariant(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleAdd();
            }}
          />
          <button
            type="button"
            className="btn-ghost"
            style={styles.addButton}
            onClick={handleAdd}
            disabled={!draftVariant.trim()}
          >
            登録
          </button>
        </div>
      )}
    </div>
  );
}

function SuperArtGroupBody({
  characterId,
  moves,
  value,
  onChange,
}: {
  characterId: string;
  moves: MoveDefinition[];
  value: string;
  onChange: (name: string, displayName?: string, finishingSpecialVariant?: string) => void;
}) {
  const renameMoveDefinition = useAppStore((state) => state.renameMoveDefinition);
  const setMoveDefinitionHasSpecialVariant = useAppStore(
    (state) => state.setMoveDefinitionHasSpecialVariant,
  );
  const setMoveDefinitionSpecialVariantOptions = useAppStore(
    (state) => state.setMoveDefinitionSpecialVariantOptions,
  );
  const setMoveDefinitionFinishesComboOnSelect = useAppStore(
    (state) => state.setMoveDefinitionFinishesComboOnSelect,
  );

  // SAはどれを使っても経路が変わらない締め方になることが多いため、SA1〜3を1本ずつ分岐
  // させず「SA1/SA2/SA3」のように「/」区切りで束ねて1つのノードとして置けるようにする
  // （実際に使ったSAは末端ノードのBranchStatsEditor.tsxで選ぶ。2026-10-16ユーザー要望）。
  // 「選択」ボタン自体を複数同時に押せるトグルにし、専用のチェックボックスは置かない
  // （2026-10-16ユーザー指摘：別のチェックは不要、「選択」を複数押せれば十分）
  const selectedNames = value.split('/');
  const toggleMove = (moveName: string) => {
    const next = selectedNames.includes(moveName)
      ? selectedNames.filter((name) => name !== moveName)
      : [...selectedNames, moveName];
    // 表示順(moves配列の登録順)を保ってから「/」で結合する
    onChange(moves.filter((move) => next.includes(move.name)).map((move) => move.name).join('/'));
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {moves.map((move) => {
        // 特殊性能ありのSAは `${SA名}(${Lv等})` の形で確定する（必殺技のstock/同時押しと同じ考え方）。
        // finishesComboOnSelectの技は技名を焼き込まない（末端ノードのbranchStats側で選ぶ）ため、
        // このピッカーのvalue文字列からは今どのLv.が選ばれているか分からず、ハイライトできない
        const activeVariant =
          !move.finishesComboOnSelect &&
          move.hasSpecialVariant &&
          value.startsWith(`${move.name}(`) &&
          value.endsWith(')')
            ? value.slice(move.name.length + 1, -1)
            : null;

        return (
          <div key={move.id} style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <MovePill
                label="選択"
                active={selectedNames.includes(move.name)}
                title="複数同時に選ぶと「SA1/SA2」のように1つのノードにまとめられます"
                onClick={() => toggleMove(move.name)}
              />
              <input
                type="text"
                className="input-field"
                style={styles.superArtNameInput}
                value={move.name}
                onChange={(event) => renameMoveDefinition(characterId, move.id, event.target.value)}
              />
            </div>

            <label style={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={move.hasSpecialVariant ?? false}
                onChange={(event) =>
                  setMoveDefinitionHasSpecialVariant(characterId, move.id, event.target.checked)
                }
              />
              特殊性能あり（ホールドでLv.が変わる等）
            </label>

            {move.hasSpecialVariant && (
              <label style={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={move.finishesComboOnSelect ?? false}
                  onChange={(event) =>
                    setMoveDefinitionFinishesComboOnSelect(characterId, move.id, event.target.checked)
                  }
                />
                常にコンボの締めで使う（この後に技を繋げない）
              </label>
            )}

            {move.hasSpecialVariant && (
              <SpecialVariantRegistration
                options={move.specialVariantOptions ?? []}
                activeVariant={activeVariant}
                onSelectVariant={(variant) =>
                  move.finishesComboOnSelect
                    ? // 常にコンボの締めで使う技は、ノード名を素の技名のまま確定し、実際に
                      // 使った特殊性能は末端ノードのbranchStats.finishingSpecialVariantへ
                      // 直接渡す（呼び出し側で反映する。SideDrawerPanel参照）
                      onChange(move.name, undefined, variant)
                    : // それ以外は必殺技の特殊性能選択と同じく、木のノード上にはvariantの
                      // 文字列だけをそのまま表示する（moveNameは技データ照合用のキーとして
                      // `${name}(${variant})`のまま保つが、表示はそれとは独立させることで
                      // 「SA1(SA1|Lv. 1)」のような技名の二重表記を避ける）
                      onChange(`${move.name}(${variant})`, variant)
                }
                onOptionsChange={(next) => setMoveDefinitionSpecialVariantOptions(characterId, move.id, next)}
                canManage={canConfigureMoveDefinitionsLocally()}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function WalkPicker({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [direction, setDirection] = useState<'前' | '後'>('前');
  const [fromFrame, setFromFrame] = useState('');
  const [toFrame, setToFrame] = useState('');

  const composedLabel =
    fromFrame && toFrame ? `${direction}歩き(${fromFrame}F~${toFrame}F)` : `${direction}歩き`;

  return (
    <div style={styles.walkBox}>
      <div style={styles.walkTitle}>歩き</div>

      <div style={styles.buttonRow}>
        {(['前', '後'] as const).map((d) => (
          <MovePill key={d} label={`${d}歩き`} active={direction === d} onClick={() => setDirection(d)} />
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="number"
          className="input-field"
          style={styles.frameInput}
          placeholder="開始F"
          value={fromFrame}
          onChange={(event) => setFromFrame(event.target.value)}
        />
        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>F 〜</span>
        <input
          type="number"
          className="input-field"
          style={styles.frameInput}
          placeholder="終了F"
          value={toFrame}
          onChange={(event) => setToFrame(event.target.value)}
        />
        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>F</span>
      </div>

      <MovePill
        label={`この内容で選択（${composedLabel}）`}
        active={value === composedLabel}
        onClick={() => onChange(composedLabel)}
      />
    </div>
  );
}

function MovePill({
  label,
  active,
  pending = false,
  disabled = false,
  title,
  onClick,
}: {
  label: string;
  active: boolean;
  // 「今まさに選択中（value と一致）」ではなく「強度・呼び名を選んでいる最中でまだ確定していない」
  // 状態を示す弱めの見た目。activeと同時にtrueにはならない想定
  pending?: boolean;
  // 「特定の技の直後にしか出せない派生技」が、今の直前ノードでは条件を満たさない場合に
  // 選べないようにする（MoveNamePicker.tsxのrequiredPrecedingMoveName参照）
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        ...styles.pill,
        borderColor: active ? 'var(--accent)' : pending ? 'var(--accent)' : 'var(--border)',
        background: active ? 'var(--accent)' : 'var(--bg-elevated)',
        color: active ? '#fff' : pending ? 'var(--accent)' : 'var(--text-secondary)',
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {label}
    </button>
  );
}

const styles: Record<string, CSSProperties> = {
  buttonRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    border: '1px solid var(--border)',
    borderRadius: 999,
    padding: '6px 8px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
  },
  managedPillWrapper: {
    position: 'relative',
    display: 'inline-flex',
  },
  removeButton: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 16,
    height: 16,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '50%',
    border: '1px solid var(--border)',
    background: 'var(--bg-surface)',
    color: 'var(--text-muted)',
    fontSize: 10,
    lineHeight: 1,
    cursor: 'pointer',
  },
  addInput: {
    fontSize: 12,
    padding: '6px 10px',
  },
  checkboxLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: 'var(--text-secondary)',
    cursor: 'pointer',
  },
  addButton: {
    flex: '0 0 auto',
    padding: '6px 12px',
    fontSize: 12,
  },
  fieldset: {
    border: '1px solid var(--border)',
    borderRadius: 10,
    padding: 10,
  },
  legend: {
    fontSize: 11,
    fontWeight: 800,
    // text-mutedだと暗すぎて読みにくいとの指摘（2026-09-29ユーザー指摘）。
    // 主張しすぎないtext-primaryではなく、その中間のtext-secondaryへ明るくする
    color: 'var(--text-secondary)',
    padding: '0 4px',
  },
  emptyHint: {
    fontSize: 12,
    color: 'var(--text-muted)',
  },
  walkBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTop: '1px dashed var(--border)',
    display: 'grid',
    gap: 6,
  },
  walkTitle: {
    fontSize: 11,
    fontWeight: 800,
    color: 'var(--text-secondary)',
  },
  frameInput: {
    width: 64,
    fontSize: 12,
    padding: '6px 8px',
  },
  superArtNameInput: {
    width: 120,
    minWidth: 0,
    flex: '0 0 auto',
    fontSize: 12,
    padding: '6px 10px',
  },
};
