// src/components/icons/ButtonIcon.tsx
// 「コマンド表示」機能用の、パンチ/キックを表す丸いマーク。
// - 通常技（弱P等）：弱=水色／中=黄／強=赤で色分けする（2026-10-24ユーザー指摘で配色修正）
// - 必殺技：強度に関わらず白黒（モノクロ）で表現する（強度は別の手段で表せるため、
//   このマーク自体は技の「P/Kどちらか」だけを伝える役割に絞る。2026-10-24ユーザー要望）
// アイコン画像はユーザーがpublic/images/icons/に用意した素材（fist.png：拳の線画、
// leg.png：足裏のシルエット）を加工したものを使う。fist.pngはそのまま使えるが、
// leg.pngは元が1600x1200のキャンバスの中央に小さく描かれていて、かつ黒塗りだったため、
// 実際の絵の輪郭ぎりぎりまで余白を詰めた正方形に切り抜き、白塗りに変換したうえで、
// fist.pngと同じように縁取りの黒い輪郭線を足したleg-outlined.pngを機械的に生成して
// 置いている（絵の形自体は変更していない。2026-10-27ユーザー指摘：パンチと同じ白に
// したい／もっと大きく見せたい／パンチ同様に輪郭線で目立たせたい）

import type { CommandButton, MoveStrength } from '../../types';

// OD単体は色を持たない（下のbackground計算でモノクロ扱いにする）。OD技は本来
// 2ボタン同時押しのため、単色で塗ると「任意のボタン」という意味が伝わらず、かつ
// 見慣れない4色目が増えるだけで混乱を招く（2026-11-01ユーザー指摘：紫色のアイコンは
// OD同様モノクロでいい、見慣れない色を増やすべきではない）
const STRENGTH_COLORS: Record<'弱' | '中' | '強', string> = {
  弱: '#38bdf8', // 水色
  中: '#facc15', // 黄
  強: '#ef4444', // 赤
};

const ICON_BASE = `${import.meta.env.BASE_URL}images/icons/`;

export function ButtonIcon({
  button,
  strength = null,
  size = 20,
}: {
  button: CommandButton;
  // null/省略＝モノクロ（必殺技用）。弱/中/強/ODを渡すと色付き（通常技用）
  strength?: MoveStrength | null;
  size?: number;
}) {
  const background = strength && strength !== 'OD' ? STRENGTH_COLORS[strength] : 'var(--text-muted)';
  const label = button === 'P' ? 'パンチ' : 'キック';
  // leg-outlined.pngは元の絵の余白が少なく見えたため、拳より大きめの比率で表示する
  // （2026-10-27ユーザー指摘：もっと大きく見せたい）
  const glyphSize = Math.round(size * (button === 'P' ? 0.66 : 0.85));

  return (
    <span
      title={strength ? `${strength}${button}` : label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: '50%',
        background,
        flexShrink: 0,
      }}
    >
      <img
        src={button === 'P' ? `${ICON_BASE}fist.png` : `${ICON_BASE}leg-outlined.png`}
        alt={label}
        width={glyphSize}
        height={glyphSize}
        style={{ objectFit: 'contain' }}
      />
    </span>
  );
}
