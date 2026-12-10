// src/components/combo/CommandEditor.tsx
// 必殺技のコマンド（レバー入力の方向シーケンス＋ボタン種別）を登録するエディタ。
// 「コマンド表示」機能（専門用語なしで矢印＋色付きボタンでコンボを見せる）用の
// データ入力欄。方向パッドをクリックした順に矢印が積み上がる（numpad表記ではなく
// 矢印そのものを持つ、という2026-10-23ユーザー指定）。色（弱=黄/中=緑/強=赤、ODは
// 3色まとめて）は表示側で強度ごとに重ねるため、ここではP/Kの形だけを選ぶ。
//
// 基本はレバー入力（方向パッド＋P/K）を常時表示し、すぐ矢印を積めるようにする。
// 「コマンドなしで自動的に派生」ボタンも常時表示し、押すだけでその属性を付与できる
// （2026-10-23ユーザー指摘：レバー入力欄を出すのに1手挟む必要はない）。この属性が
// 付いている間に方向パッドを操作すると、入力ありの状態に戻る（矢印を積む＝入力あり、
// という自然な解釈）

import { useState } from 'react';
import type { CommandButton, CommandDirection, MoveCommand, MoveStrength } from '../../types';
import { ButtonIcon } from '../icons/ButtonIcon';

const DIRECTION_PAD_LAYOUT: (CommandDirection | null)[] = [
  '↖', '↑', '↗',
  '←', null, '→',
  '↙', '↓', '↘',
];

// ODは単色アイコンでは表現しない（本来2ボタン同時押しのため、単色にすると意味が
// 伝わらない。ButtonIcon側でも「指定なし」と同じモノクロ扱いになるため、選択肢自体を
// 出さない。2026-11-01ユーザー指摘：見慣れない紫色のアイコンを増やすべきではない）
const BUTTON_STRENGTHS: MoveStrength[] = ['弱', '中', '強'];

export function CommandEditor({
  command,
  onChange,
}: {
  command?: MoveCommand;
  onChange: (command: MoveCommand | undefined) => void;
}) {
  // レバー入力の下書き。「コマンドなしで自動的に派生」を一時的に選んでも、ここは
  // 保持しておき、方向パッドを再度操作した時にそのまま続きから積めるようにする
  const [draftDirections, setDraftDirections] = useState<CommandDirection[]>(
    command?.kind === 'input' ? command.directions : [],
  );
  const [draftButton, setDraftButton] = useState<CommandButton>(
    command?.kind === 'input' ? command.button : 'P',
  );
  // 技自体には強度が無い（strengthModeが'none'等）のに、実際のボタンは弱/中/強の
  // どれか1つに固定されている技のアイコン色付け用（2026-10-28ユーザー指摘：
  // 強度が存在しない技なのに強Kでしか発動できない技がある）
  const [draftButtonStrength, setDraftButtonStrength] = useState<MoveStrength | undefined>(
    command?.kind === 'input' ? command.buttonStrength : undefined,
  );

  const isAutomatic = command?.kind === 'automatic';

  const appendDirection = (direction: CommandDirection) => {
    const next = [...draftDirections, direction];
    setDraftDirections(next);
    onChange({ kind: 'input', directions: next, button: draftButton, buttonStrength: draftButtonStrength });
  };
  const removeLast = () => {
    const next = draftDirections.slice(0, -1);
    setDraftDirections(next);
    onChange({ kind: 'input', directions: next, button: draftButton, buttonStrength: draftButtonStrength });
  };
  const selectButton = (next: CommandButton) => {
    setDraftButton(next);
    onChange({ kind: 'input', directions: draftDirections, button: next, buttonStrength: draftButtonStrength });
  };
  const selectButtonStrength = (next: MoveStrength | undefined) => {
    setDraftButtonStrength(next);
    onChange({ kind: 'input', directions: draftDirections, button: draftButton, buttonStrength: next });
  };
  const toggleAutomatic = () => {
    onChange(
      isAutomatic
        ? { kind: 'input', directions: draftDirections, button: draftButton, buttonStrength: draftButtonStrength }
        : { kind: 'automatic' },
    );
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 28px)', gap: 4, opacity: isAutomatic ? 0.5 : 1 }}>
        {DIRECTION_PAD_LAYOUT.map((direction, index) =>
          direction ? (
            <button
              key={direction}
              type="button"
              className="btn-icon"
              style={{ width: 28, height: 28, fontSize: 18, fontWeight: 900 }}
              onClick={() => appendDirection(direction)}
              title={`「${direction}」を末尾に追加`}
            >
              {direction}
            </button>
          ) : (
            <span key={`empty-${index}`} />
          ),
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', opacity: isAutomatic ? 0.5 : 1 }}>
        <button
          type="button"
          className={draftButton === 'P' ? 'btn-primary' : 'btn-ghost'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, padding: '3px 10px' }}
          onClick={() => selectButton('P')}
        >
          <ButtonIcon button="P" size={24} /> パンチ
        </button>
        <button
          type="button"
          className={draftButton === 'K' ? 'btn-primary' : 'btn-ghost'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, padding: '3px 10px' }}
          onClick={() => selectButton('K')}
        >
          <ButtonIcon button="K" size={24} /> キック
        </button>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 22, color: 'var(--text-primary)' }}>
          {draftDirections.length > 0 ? (
            <span style={{ fontSize: 24, fontWeight: 900, letterSpacing: 2 }}>{draftDirections.join('')}</span>
          ) : (
            <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>（方向入力なし）</span>
          )}
          <span style={{ fontSize: 18, fontWeight: 900 }}>＋</span>
          <ButtonIcon button={draftButton} strength={draftButtonStrength} size={26} />
        </span>
        <button
          type="button"
          className="btn-ghost"
          style={{ fontSize: 11, padding: '2px 8px' }}
          onClick={removeLast}
          disabled={draftDirections.length === 0}
        >
          1つ戻す
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', opacity: isAutomatic ? 0.5 : 1 }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          アイコンの色（技自体に強度が無いが、ボタンの強さを示したい場合のみ）:
        </span>
        <button
          type="button"
          className={draftButtonStrength === undefined ? 'btn-primary' : 'btn-ghost'}
          style={{ fontSize: 11, padding: '2px 8px' }}
          onClick={() => selectButtonStrength(undefined)}
        >
          指定なし
        </button>
        {BUTTON_STRENGTHS.map((strength) => (
          <button
            key={strength}
            type="button"
            className={draftButtonStrength === strength ? 'btn-primary' : 'btn-ghost'}
            style={{ fontSize: 11, padding: '2px 8px' }}
            onClick={() => selectButtonStrength(strength)}
          >
            {strength}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={isAutomatic ? 'btn-primary' : 'btn-ghost'}
        style={{ fontSize: 11, padding: '3px 10px', justifySelf: 'start' }}
        onClick={toggleAutomatic}
        title="入力コマンドが無く、直前の技などから自動的に派生する技（コマンド表示で空欄にせず、派生があることが伝わる見た目にします）"
      >
        コマンドなしで自動的に派生
      </button>
    </div>
  );
}
