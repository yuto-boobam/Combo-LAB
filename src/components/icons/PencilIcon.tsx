// src/components/icons/PencilIcon.tsx
// 「リネーム」操作の共通アイコン。絵文字（✏️）はOS・ブラウザごとに見た目が変わり
// ダークテーマにも馴染まないため、どのリネームボタンでも同じ線画SVGに統一する
// （2026-10-22ユーザー指摘）。strokeはcurrentColorなので、ボタン側の文字色
// （.btn-iconのcolor/hover）にそのまま追従する

export function PencilIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}
