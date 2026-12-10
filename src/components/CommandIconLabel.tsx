// src/components/CommandIconLabel.tsx
// コンボ木のノードを「技名」ではなく「コマンド（矢印＋色付きボタン）」で表示するための
// 見た目部分。src/utils/moveCommandDisplay.ts が解決した表示内容を描画するだけで、
// 技名からコマンドを読み取る判定自体はそちら側に持つ（2026-10-31ユーザー要望：
// 専門用語の多い技名ではなく、コマンド表記だけでコンボを読めるようにしたい）

import type { CommandDirection } from '../types';
import { ButtonIcon } from './icons/ButtonIcon';
import type { CommandIconDisplay } from '../utils/moveCommandDisplay';
import { COMMAND_AUTOMATIC_SUFFIX } from '../utils/nodeSizing';
import { applyManualLineBreaks } from '../utils/textDisplay';

const ICON_SIZE = 18;

function DirectionLabel({ directions }: { directions: CommandDirection[] }) {
  if (directions.length === 0) return null;
  return <span style={{ fontSize: 13, fontWeight: 900, color: 'var(--text-primary)' }}>{directions.join('')}</span>;
}

export function CommandIconLabel({ icon, moveLabel }: { icon: CommandIconDisplay; moveLabel: string }) {
  if (icon.kind === 'automatic') {
    // 入力コマンドが無い技はコマンドで表現しようがないため、技名自体は表示したまま
    // 「自動派生」とだけ添える（2026-11-01ユーザー要望：（自動）だけでは技名が
    // 分からなくなってしまう）。「（自動派生）」は技名と同じ行に続けず2行目にする
    // ことで、ノード幅が技名の長さだけで決まり、周りのアイコンノードと近いサイズに
    // 収まる（2026-11-01ユーザー指摘：1行にまとめるとこのノードだけ横に長く浮いて見える）
    return (
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: 'var(--text-secondary)',
            wordBreak: 'break-word',
            whiteSpace: 'pre-line',
          }}
        >
          {applyManualLineBreaks(moveLabel)}
        </span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{COMMAND_AUTOMATIC_SUFFIX}</span>
      </span>
    );
  }

  if (icon.kind === 'badges') {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
        {icon.segments.map((segment, index) => (
          <span key={index} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            {index > 0 && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>▶</span>}
            <DirectionLabel directions={segment.direction ? [segment.direction] : []} />
            <ButtonIcon button={segment.button} strength={segment.strength} size={ICON_SIZE} />
          </span>
        ))}
      </span>
    );
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', justifyContent: 'center' }}>
      <DirectionLabel directions={icon.directions} />
      {icon.kind === 'single' ? (
        <ButtonIcon button={icon.button} strength={icon.strength} size={ICON_SIZE} />
      ) : (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
          <ButtonIcon button={icon.button} strength={icon.strengths?.[0]} size={ICON_SIZE} />
          <ButtonIcon button={icon.button} strength={icon.strengths?.[1]} size={ICON_SIZE} />
        </span>
      )}
    </span>
  );
}
