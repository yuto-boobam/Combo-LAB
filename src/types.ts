// src/types.ts
// Combo-LAB のデータモデル。
//
// 木構造について: 1キャラクターは複数の独立したコンボ木（森）を持つ。
// 「小P始動」「中K始動」のように始動技ごとに別の木があり、ComboTree がその1本を表す。
// MoveNode は src/lib/tree の TreeNodeLike（{id, children}）を満たす。

/** 5段階評価 */
export type Rating5 = 1 | 2 | 3 | 4 | 5;

// ── 技マスタ ─────────────────────────────────────────────────────────────

/**
 * 技のカテゴリ。
 * normal(通常技) / air(空中技) / system(共通システム) は全キャラ共通の固定リストで、
 * Character.moveList には保存しない（src/data/commonMoves.ts を参照）。
 * unique(特殊技) / special(必殺技) / superArt(SA) はキャラ固有のため、
 * ユーザーが手入力で登録したものを Character.moveList に保存し、以後ボタンとして再利用する。
 */
export type MoveCategory = 'normal' | 'air' | 'unique' | 'special' | 'superArt' | 'system';

/** 必殺技の強度4種 */
export type MoveStrength = '弱' | '中' | '強' | 'OD';

/** 必殺技の強度モード（MoveDefinition.strengthMode参照）。未設定なら弱/中/強/ODの4強度 */
export type SpecialMoveStrengthMode = 'none' | 'normalOd' | 'level' | 'fixed';

/**
 * 「コマンド表示」機能（専門用語なしで矢印＋ボタンでコンボを見せる、2026-10-23ユーザー要望）
 * 用の方向。レバー入力の8方向をそのまま矢印で持つ（数字表記にはしない、という指定）
 */
export type CommandDirection = '↑' | '↗' | '→' | '↘' | '↓' | '↙' | '←' | '↖';
export const COMMAND_DIRECTIONS: CommandDirection[] = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

/**
 * コマンド表示用のボタン種別。色（弱=黄/中=緑/強=赤、ODは3色まとめて表示）は技の強度側
 * （MoveStrength）から決まるため、MoveCommand自体はP/Kの形（アイコンの違い）だけを持つ
 */
export type CommandButton = 'P' | 'K';
export const COMMAND_BUTTONS: CommandButton[] = ['P', 'K'];

/**
 * 必殺技1つぶんのコマンド（MoveDefinition.command参照）。未設定（undefined）＝まだ
 * 登録していない、と区別するため、以下の2種類を明示的に持つ（2026-10-23ユーザー指摘）。
 * - 'input': レバー入力＋ボタンで発動する技。directionsは0個でもよい（方向入力が無く
 *   特定のボタンだけで発動する技もあるため。0個を「未登録」と区別するためkindで明示する）。
 *   buttonStrengthは、技自体には強度の概念が無い（MoveDefinition.strengthModeが
 *   'none'/'level'など）のに、実際のボタン入力は弱/中/強のどれか1つに固定されている技
 *   （例: 技としては1種類しかないが、強Kでしか発動できない技）のアイコン色付けだけに使う
 *   任意項目。技に強度のバリエーションがある技（通常の4強度等）は、行ごとの強度が
 *   そのままアイコン色になるため使わない（2026-10-28ユーザー指摘）
 * - 'automatic': 入力コマンドが無く、直前の技などから自動的に派生する技。コマンド表示では
 *   「未登録で空欄」ではなく、派生があること自体が伝わる専用の見た目にする
 */
export type MoveCommand =
  | { kind: 'input'; directions: CommandDirection[]; button: CommandButton; buttonStrength?: MoveStrength }
  | { kind: 'automatic' };

/** キャラごとの技候補（サイドドロワーの「技」選択欄に並ぶ）。unique/special/superArtのみで使用 */
export type MoveDefinition = {
  id: string;
  name: string; // 技名（例: "波動拳"、SAの場合はキャラ固有のSA名）
  category: MoveCategory;
  // 必殺技(special)のみで使う、木のノード上に表示する短い呼び名。未設定なら name をそのまま使う
  shortName?: string;
  /**
   * 必殺技(special)・SA(superArt)で使う。ストック・同時押し・ホールドLvなど、強度（必殺技）や
   * 名前選択（SA）だけでは技の状態を表現しきれない技かどうか。falsyな技は従来通り確定する
   * （デフォルトの見た目・手数は変わらない）
   */
  hasSpecialVariant?: boolean;
  /**
   * SA(superArt)のみで使う。技名選択時にさらに選ばせる特殊性能の選択肢一覧
   * （例: SAのホールドLvで["Lv2","Lv3"]）。必殺技(special)は強度ごとに選択肢が異なりうる
   * ため、代わりに specialVariantsByStrength を使う
   */
  specialVariantOptions?: string[];
  /**
   * 必殺技(special)のみで使う。強度ごとに使える特殊性能の選択肢一覧
   * （例: イングリッドのサンフレアで { 弱: ["チャージ"], 中: ["Lv.0"], 強: ["Lv.1","Lv.2"],
   * OD: ["Lv.1","Lv.2"] }）。キーが存在しない・空配列の強度は特殊性能なしの
   * プレーンな `${強度}${技名}` のまま確定する
   */
  specialVariantsByStrength?: Partial<Record<MoveStrength, string[]>>;
  /**
   * specialVariantsByStrengthの選択肢（例:「OD弾弱派生」）ごとに、コマンド表示の
   * アイコン色を上書きする。主にOD技なのに選択肢ごとに実際のボタン強度が弱/中/強の
   * どれか1つに決まっている場合に使う（例:「OD息吹の震撼」のうち「OD弾弱派生」は
   * 実際には弱ボタン1つで出る）。指定があれば、その行のアイコンは強度に応じた単色
   * アイコン1つで表示される。未指定の選択肢は従来通りOD強度のモノクロ2つ
   * （任意のボタン2つ、の意）のまま。技を複数のMoveDefinitionに分けず、1つの技の
   * ままでも正しい色のアイコンを出したい、という要望のための項目
   * （2026-10-29ユーザー要望）
   */
  specialVariantButtonStrengths?: Partial<Record<string, MoveStrength>>;
  /**
   * SA(superArt)・必殺技(special)を問わず、特殊性能ありの技でのみ使う。trueなら「特殊性能を
   * 選んでも技名は変えず、実際に使った特殊性能は末端ノードのbranchStats側で持つ」という
   * 前提とし、特殊性能を選んだ時にノード名へ焼き込まず（技名は素のまま、例:「SA1」
   * 「弱ランヴェルセ」）、代わりに末端ノードの`ComboBranchStats.finishingSpecialVariant`へ
   * 直接セットする（MoveNamePicker/SideDrawerPanel参照）。falseまたは未設定なら従来通り
   * `${技名}(${特殊性能})`をノード名に焼き込む（この後さらに技を繋げる可能性がある技向け）。
   * マネージュ・ドレのメダルLvのように「木では同じ技名のまま使い、実際のレベルは枝ごとに
   * 違う」場合はtrueにする（2026-09-30ユーザー要望：SA以外の必殺技にも対応）
   */
  finishesComboOnSelect?: boolean;
  /**
   * 必殺技(special)のみで使う。未設定なら従来通り弱/中/強/ODの4強度から選ばせる
   * （`specialVariantsByStrength`を使う強度ベースの選択のまま）。
   * - 'none': 強度そのものが存在しない技（例: 電刃錬気のような単発の構え技）。
   *   技名は強度を挟まず`${技名}`のまま即確定する
   * - 'normalOd': 強度が「無印」と「OD」の2つしかない技。`${技名}`と`OD${技名}`の
   *   2択だけを出す（弱/中/強の3段階は無い）
   * - 'level': 強度ではなく`specialVariantOptions`のフラットな一覧から直接選ばせる
   *   （SA(superArt)と同じ選び方）。技名も`${技名}(${特殊性能})`のように強度を含めずに
   *   確定する（例:「サンフレア(ビーム|Lv. 1)」。イングリッドのビーム系
   *   (チャージ→Lv.0〜3)のように、強度ボタンとLv.が実質無関係で「強度選択」という
   *   手順自体が不要な技向け。旧`hasFlatVariants: true`に相当）
   * - 'fixed': 弱/中/強/ODのうち1つでしか出せない技（例: 強キックでしか出ない技）。
   *   どの強度かはfixedStrengthで持つ。技名は`${fixedStrength}${技名}`のまま即確定する
   *   （'none'と同様、存在しない強度を選択肢に出さないことで誤登録を防ぐ。
   *   2026-10-28ユーザー要望）
   */
  strengthMode?: SpecialMoveStrengthMode;
  /**
   * strengthMode==='fixed'の技のみで使う。弱/中/強/ODのうち、その技が実際に出せる
   * ただ1つの強度。技データ画面のコマンド表示（アイコンの色）にもそのまま使われる
   */
  fixedStrength?: MoveStrength;
  /**
   * 必殺技(special)のみで使う。「追加入力による追撃部分は別の技として扱われ、補正が
   * 別に乗る」ゲーム固有の仕様に対応するため、追撃部分は元の必殺技とは別のMoveDefinition
   * として登録し、木の上では元の技のノードの子ノードとして繋ぐ（1段目→2段目をそれぞれ
   * 独立したノードにすることで、補正の自動計算はそのまま正しく機能する）。
   * この技が「特定の技の直後にしか出せない派生技」の場合、ここにその基点となる技名
   * （MoveDefinition.name。強度接頭辞は含めない素の名前）を設定すると、木にノードを
   * 追加/変更する際、直前のノード（親ノード）の技名（強度を除いた素の名前）がこれと
   * 一致する場合しか選べなくなる（MoveNamePicker参照）。これにより「本来ありえない
   * 場所に派生技だけを単体で置いてしまう」誤登録を防ぐ。未設定＝制約なし
   * （2026-09-17ユーザー要望）
   */
  requiredPrecedingMoveName?: string;
  /**
   * requiredPrecedingMoveNameと併用。設定すると、直前の技の名前だけでなく強度
   * （弱/中/強/OD）まで一致しないと選べなくなる（例:「OD息吹の震撼」はOD版の
   * 「息吹の円筒」の直後にしか出せない、弱/中/強版の後では出せない、という制約）。
   * 未設定＝従来通り強度は問わない（2026-10-29ユーザー要望）
   */
  requiredPrecedingMoveStrength?: MoveStrength;
  /**
   * requiredPrecedingMoveNameと併用。trueにすると、直前の技（制約で指定した技）は
   * 実戦では別ヒットとして数えるべきでない「派生のためだけに経由する技」とみなし、
   * コンボのダメージ・Dゲージ・SAゲージの自動計算から直前ノードぶんを自動的に除外する
   * （マノンのメダル切り替えのように、直前の技自体は実際には当たっていない/経由用の技の
   * 場合に使う。従来は直前ノードに「空振り」属性を手動で付ける必要があったが、
   * 「どれが経由用か」は技の登録側で決まっているはずのため、手動の属性付与に頼らず
   * 自動判定できるようにした。木の上で実際に親子関係になっている時点でrequiredPrecedingMoveName/
   * Strengthの制約は満たされている前提のため、強度までは再検証しない）。
   * 未設定＝従来通り直前ノードのダメージも通常通り加算する（2026-11-01ユーザー要望）
   */
  excludesPrecedingMoveFromDamage?: boolean;
  /**
   * 必殺技(special)のみで使う。「コマンド表示」機能（専門用語なしで矢印＋色付きボタンで
   * コンボを見せる）用に、レバー入力の方向シーケンスとボタン種別（P/K、形で区別）を
   * 登録する。強度（弱/中/強/OD）はここでは持たず、表示側で強度ごとに色を重ねる
   * （弱中強の同じ技は、同じdirections/buttonのまま色だけ変わる）。未設定ならその技は
   * コマンド表示に対応しない（従来通りの技名表示のまま。2026-10-23ユーザー要望）
   */
  command?: MoveCommand;
};

// ── ノードの属性 ──────────────────────────────────────────────────────────

export type NodeAttributeType =
  | 'hit'              // ヒット
  | 'guard'            // ガード
  | 'whiff'            // 空振り
  | 'situational'      // 状況限（本体色グループのクイック切替用。キャラ限定でも同じ本体色になる）
  | 'characterLimited' // キャラ限定
  // 画面端でないと繋がらないコンボ。位置限定の中でも圧倒的に登録数が多いため、2026-10-04の
  // ユーザー指摘を受けて「状況限（situational）」の一要素から独立させた専用の属性にした。
  // 本体色グループには含めず、ノード隅の専用バッジ（端限定＝「端」の文字）で示す
  // （詳細はsrc/utils/nodeVisualStyle.ts参照）
  | 'cornerLimited'    // 端限定
  // 端限定以外の位置限定（例:「画面中央限定」）。cornerLimitedと区別できるよう、どんな位置かを
  // NodeAttribute.noteに自由記述する。本体色グループには含めず、専用バッジ（「所」の文字）で示す
  | 'positionLimited'  // 位置限定（端以外）
  // このノードの技がヒットすると、攻撃側と防御側の画面上の位置が入れ替わる（端限定・位置限定と
  // 同じく専用バッジで示す。本体色グループには含めない）。木のノード上は「替」の1文字で示す
  // （2026-11-05ユーザー要望）
  | 'positionSwap'     // 入れ替え
  | 'counter'          // カウンター(CH)
  | 'punishCounter'    // パニッシュカウンター(PC)
  | 'rush'             // ラッシュ
  | 'airHit'           // 空中ヒット
  | 'delay'            // ディレイ
  | 'okizeme'          // 起き攻め
  | 'other'            // その他
  // 以下3つは色を割り当てず（本体色/枠線色グループには含めない）、独立したチェックボックス
  // として追加した属性（2026-09-26ユーザー要望）。
  // wallSplat・stun・airPunishCounterは共通システム技「インパクト」でしか起こらないため、
  // 技名が「インパクト」のノードでのみ選べるようにする
  // （AttributeEditor.tsxのisImpactMove参照。2026-09-30ユーザー指定：以前はwallSplat・stunが
  // 末端ノード限定・airPunishCounterは無制限だったが、インパクト限定に統一した）。
  // wallSplat・stunはガードで受けた場合とヒットした場合とで状況が大きく異なるため、
  // チェックを入れた後に「ガード」「ヒット」のどちらだったかを選べるようにする
  // （下記NodeAttributeのhitOrGuard参照。2026-09-27ユーザー指摘：単に有無だけでなく
  // ガード/ヒットを選べるようにしたい）
  | 'wallSplat'        // 壁やられ
  | 'airPunishCounter' // 空中パニカン
  | 'stun'             // スタン
  // このノードで1本のコンボを終える（この後に続くノードは、起き攻めセットアップなど
  // 別のコンボの始まりとして扱う）目印。ダメージ補正計算をここで区切って独立させるための
  // 境界として使う（src/utils/comboGaugeCalc.tsのsplitPathIntoComboSegments参照）。
  // インパクト技のノードでは表示しない（AttributeEditor.tsx参照。2026-09-30ユーザー要望）
  | 'comboEnd';         // コンボ終了

/** wallSplat・stun属性が「ガードで発生したか」「ヒットで発生したか」。未選択はnull */
export type ImpactHitOrGuard = 'guard' | 'hit';

/**
 * characterLimited / positionLimited / other は自由記述メモを伴う。
 * wallSplat / stun は発生条件（ガード/ヒット、未選択ならnull）を伴う。
 * それ以外は type だけで意味が完結する。
 */
export type NodeAttribute =
  | { type: 'characterLimited'; note: string }
  | { type: 'positionLimited'; note: string }
  | { type: 'other'; note: string }
  | { type: 'wallSplat'; hitOrGuard: ImpactHitOrGuard | null }
  | { type: 'stun'; hitOrGuard: ImpactHitOrGuard | null }
  | {
      type: Exclude<
        NodeAttributeType,
        'characterLimited' | 'positionLimited' | 'other' | 'wallSplat' | 'stun'
      >;
    };

// ── 枝（コンボ）の統計情報 ──────────────────────────────────────────────────

/**
 * root→leaf の1パス（=1つの枝）に紐づく統計。
 *
 * 入力欄は「葉ノード（子を持たない）」または「ガード」「空振り」のいずれかの属性を持つ
 * ノードにのみ表示する（表示条件は src/components/combo/SideDrawerPanel.tsx の
 * showStatsEditor を参照）。
 */
/** 枝の始動条件（通常/カウンター/パニッシュカウンターは排他）。「SAは基本除外」等、
 * どのカテゴリの技に効くかは技によって異なるため、ここでは条件の記録のみ行う */
export type BranchStartHitCondition = '通常' | 'カウンター' | 'パニカン';

/** ComboBranchStats.finishingMoveOptionsの1件ぶん（任意の技＋その技自身の特殊性能） */
export type FinishingMoveOption = {
  name: string;
  // nameの技がhasSpecialVariant（特殊性能あり）の場合に、実際に使った特殊性能（例:「Lv. 1」）。
  // 無ければnull。このノード自身の特殊性能を表すComboBranchStats.finishingSpecialVariantとは
  // 別物（どちらも同時に関係しうるため、例えばこのノード自身もLv違いのSAで、かつ
  // その後に続く技も別のLv違いの技、というケースを区別できるように分けている）
  specialVariant: string | null;

  /**
   * この技で締めた場合専用の評価・記録項目（このノード自身のComboBranchStatsの対応フィールド
   * とは独立。2026-10-03ユーザー要望：どの技で締めたかによって評価や終わり際の状況
   * （フレーム・投げ間合い・起き攻め可否）も変わるため、技ごとに個別登録できるようにする）。
   * 省略可能なのは、登録技自体（name/specialVariant）だけを持つ旧形式データとの後方互換のため
   * （読み取り側は??でデフォルト値を補う。src/utils/branchStatsDefaults.tsの
   * createDefaultFinishingMoveOption参照）
   */
  damageRating?: Rating5 | null;
  dGaugeRating?: Rating5 | null;
  saGaugeRating?: Rating5 | null;
  carryRating?: Rating5 | null;
  okizemeRating?: Rating5 | null;
  difficultyRating?: Rating5 | null;
  overallRating?: Rating5 | null;
  isOverallRatingAutoSynced?: boolean;
  plusFrame?: number | null;
  // 置き攻めライブラリ（Character.okizemeTrees）からの選択を不可にするか。同じ有利フレームでも
  // 間合いが異なり一律には選べないため、自動選択ではなく手動の除外フラグとして持つ
  // （2026-10-09ユーザー要望で「起き攻め可能」から反転・改名。選択UI自体はPhase 2で実装予定で、
  // 現時点ではこのフラグは連動先が無い）
  okizemeUnavailable?: boolean;
};

export type ComboBranchStats = {
  damage: number | null;
  dGaugeChange: number | null; // 回収+ / 消費-
  /**
   * この枝で相手のDゲージを削った量。SAのヒットが相手のDゲージを削る仕様
   * （`MoveHitStats.dGaugeChipPunishCounter`、SAに限り「ヒット時」の削り量として扱う）
   * に基づく。SA以外でも`punishCounter`属性が付いたノード（始動技候補の「PC」条件選択時等）
   * は同じ値をヒット時の削り量として加算する。ジャストパリィ始動（常にパニッシュカウンター
   * 扱い）の場合は自動計算側で半分にする（実機確認済み。攻撃側自身のDゲージ増減=
   * dGaugeChangeとは独立）
   */
  opponentDGaugeChip: number | null;
  saGaugeGain: number | null;

  /**
   * damage/opponentDGaugeChip/dGaugeChange/saGaugeGainの4欄が、自動計算値に追従したままか
   * （true）、ユーザーが手で書き換えて固定されたか（false）。trueの間はSideDrawerPanel.tsxの
   * 自動計算欄への反映useEffectが、経路上の技データが後から変わって計算結果が変化するたびに
   * 欄の値を常に最新へ上書きし続ける。falseになったら（NumberField/GaugeChangeFieldで
   * ユーザーが直接値を入力した時点で自動的にfalseになる）、「自動計算に戻す」ボタンを押すか
   * 前提そのものが変わってupdateAndResetAutoFieldsでnullに戻るまで上書きされない
   * （2026-09-29ユーザー指摘：技データを後から修正しても、既に自動入力済みの欄が古い値の
   * まま反映されない問題を解消したい）
   */
  isDamageAutoSynced: boolean;
  isOpponentDGaugeChipAutoSynced: boolean;
  isDGaugeChangeAutoSynced: boolean;
  isSaGaugeGainAutoSynced: boolean;

  damageRating: Rating5 | null;
  dGaugeRating: Rating5 | null;
  saGaugeRating: Rating5 | null;
  /** 相手を画面端まで運べるか・運びやすさの評価（コーナーキャリー） */
  carryRating: Rating5 | null;
  /**
   * この枝(コンボ)の後に続く起き攻めの内容の評価（2026-08-30ユーザー要望で追加）。
   * 「コンボ終了」属性を持ち、かつこの後にもノードが続いている場合（起き攻めを挟んで
   * 2本目のコンボへ繋がる場面）にのみ編集UIに表示する（2026-10-09ユーザー要望で条件を限定。
   * それ以外の通常の締めでは、起き攻めの内容自体は置き攻めライブラリ側で管理する）
   */
  okizemeRating: Rating5 | null;
  /**
   * okizemeRatingが何に由来するか。false（デフォルト）＝「特別」。このコンボ木自身の
   * 続きノードが起き攻めそのものであり、okizemeRatingは引き続き手入力。
   * true＝「普通」。置き攻めライブラリの特定ノード(linkedOkizemeNodeRef)を選び、
   * okizemeRatingはそのノードのstats.frameRatingsのうち、このノード自身のplusFrame
   * （有利フレーム）を含む帯のratingへ常に追従する（読み取り専用。手動上書きは許さない
   * 片方向の同期）（2026-10-09ユーザー要望：Phase 2の一部。2026-10-13ユーザー要望で
   * 単一evaluationRatingから帯ごとの評価へ変更）
   */
  isOkizemeFromLibrary: boolean;
  /**
   * isOkizemeFromLibraryがtrueの時だけ使う、置き攻めライブラリ側の参照先。
   * 「有利フレーム」は新規フィールドを作らず、既存のComboBranchStats.plusFrame
   * （このノード自身の「プラスフレーム」欄）をそのまま使う。参照先がライブラリから
   * 削除された場合はfindNodeInOkizemeTreesがnullを返し、okizemeRatingはnullへ同期される
   */
  linkedOkizemeNodeRef: { treeId: string; nodeId: string } | null;
  /** この枝(コンボ)の難易度の評価（2026-08-30ユーザー要望で追加。5＝簡単、1＝難しい。
   * 他の評価項目と同じ「5が良い」向きで統一されているため、総合評価の加重平均に
   * そのまま（向きを反転せずに）含められる） */
  difficultyRating: Rating5 | null;
  overallRating: Rating5 | null;
  /**
   * overallRatingが、他の6項目（ダメージ/Dゲージ/SAゲージ/運び/起き攻め内容/難易度）
   * からの加重平均に追従したままか（true）、ユーザーが手で選んで固定されたか（false）。
   * isDamageAutoSynced等と同じ考え方（src/utils/overallRating.ts参照）。
   * 重み付けはダメージ・起き攻め内容・Dゲージ＞運び＞SAゲージ・難易度
   * （2026-10-02ユーザー指定）。未入力の項目は無視し、入力済みの項目だけで加重平均する
   */
  isOverallRatingAutoSynced: boolean;

  // 具体的なフレーム数（例: +3）。ケースバイケースで変わりやすいため、技データ側の
  // プリセットは持たずコンボの枝ごとに都度手入力する（2026-09-29ユーザー要望で
  // 技データ側のgroundPlusFrame/airPlusFrameおよびそれを参照する仕組みを廃止）
  plusFrame: number | null;
  // 置き攻めライブラリ（Character.okizemeTrees）からの選択を不可にするか。同じ有利フレームでも
  // 間合いが異なり一律には選べないため、自動選択ではなく手動の除外フラグとして持つ
  // （2026-10-09ユーザー要望で「起き攻め可能」から反転・改名。選択UI自体はPhase 2で実装予定で、
  // 現時点ではこのフラグは連動先が無い）
  okizemeUnavailable: boolean;

  /**
   * この枝（コンボ、またはグループ化された連携の締め）をお気に入り登録したか。
   * branchStats自体が「葉ノード、またはガード/空振り属性を持つノード」＝コンボや
   * グループの中で一番後ろに来るノードにしか表示されないため、この項目も自然と
   * そこにしか出てこない（ユーザー要望）
   */
  isFavorite: boolean;

  /**
   * この枝が前提とする始動条件のチェック項目。同じコンボでもカウンター始動だと
   * 始動補正が変わりダメージ・ゲージが変わるため、枝を作り直さずに条件だけ記録できるようにする。
   * 現状は記録のみで、この条件によるダメージ・ゲージの自動再計算はまだ実装していない
   * （将来のノード自動計算機能の足掛かり）。
   */
  startHitCondition: BranchStartHitCondition | null;
  isJustParryStart: boolean; // ジャストパリィ始動か
  isRushStart: boolean; // (ドライブ)ラッシュ始動か
  usesCA: boolean; // CA（クリティカルアーツ）を使うコンボか

  /**
   * この枝がSA(superArt、特殊性能あり)で終わる場合に、実際に使った特殊性能（例:「Lv. 1」）。
   * ノード自体は特殊性能を選ばず技名だけ（例:「SA1」）で置いたまま、この枝の終端でどのLv.を
   * 使ったかだけを記録したいケース用（ノード側で既に`SA1(Lv. 1)`のように特殊性能込みで確定
   * している場合や、SAで終わらない枝ではnullのまま）。技データの参照キーは
   * `${末端ノードのmoveName}(${finishingSpecialVariant})`になる
   */
  finishingSpecialVariant: string | null;

  /**
   * この末端ノードの直後に繋いで終えることもある技を、複数登録できる（例:「SA2」「強昇竜拳」）。
   * 空配列 = 何も繋がない（このノード自身で終わる）パターンのみ。あえて使わないことも多い技
   * （SA締めを確定させず残しておきたい場合等）や、「B→C」「B→SA」のように同じノードBから
   * 複数の終わり方がありうる場合に、木を分岐させずそれぞれ記録できるようにする
   * （2026-10-03ユーザー要望：以前は1つしか登録できず、分岐しうる終わり方を同時に
   * 記録できなかった。このノード自身で終わるパターンを含め、登録した技の数だけ
   * ダメージ等を個別に確認できる。詳細はsrc/utils/comboGaugeCalc.tsのwithFinishingMove、
   * 一覧表示はsrc/utils/comboRanking.ts参照）。
   * ダメージ・SAゲージ・Dゲージの自動計算（このノード自身の値。damage欄等）は、何も追加しない
   * 状態（このノード自身で終わる場合）を基準に行う。各登録技を追加した場合の値は、呼び出し側が
   * 個別にwithFinishingMove経由で計算し、この配列には保存しない（木構造を変えずに済む代わりに、
   * 技データが変わった時も常に最新の値を再計算で表示するため）
   */
  finishingMoveOptions: FinishingMoveOption[];

  /**
   * root（始動技）がstartingMoveOptionsを持つ「汎用コンボ」の場合に、この枝で実際に
   * 使った始動技（候補一覧の中の1つ＝1つ以上のmoveNameの並び。ジャンプ攻撃始動のように
   * 2技以上を経由する候補もあるため配列）。null＝未選択（この枝のダメージ・ゲージ
   * 自動計算は行われない。src/utils/comboGaugeCalc.tsのresolvePath参照）。
   * 通常の木（rootが実技）では常にnullのままでよい
   */
  startingMoveNames: string[] | null;

  /**
   * startingMoveNamesで選んだ始動技チェーンの最後の技（続きに直接つながる技）が
   * 複数ヒット技の場合に、実際に何段目でキャンセルしたか（1始まり）。
   * null＝キャンセルしていない（全段ヒットしたものとして計算する）。
   * 技マスタ側でその段にキャンセル種類（MoveHitStats.cancelType）が設定されている
   * 段だけが選択候補になる（2026-09-16ユーザー要望：多段技の始動技でキャンセルの
   * 有無を判別できるようにしたい）。詳細はsrc/utils/comboGaugeCalc.tsのresolveStartingMove参照
   */
  startingMoveCancelHitIndex: number | null;
};

// ── ノード（技） ──────────────────────────────────────────────────────────

export type MoveNode = {
  id: string;
  moveName: string; // 技名（技マスタから選んだ時点のスナップショット）。ドロワー・見出し・エクスポート等で使う正式名称
  // 木のノード上の表示用（必殺技の呼び名選択時・SAの特殊性能選択時のスナップショット）。
  // 未設定なら moveName を使う
  displayName?: string;
  attributes: NodeAttribute[];
  specialNote: string; // 「ディレイ~F」のような特殊記入。基本は空文字

  // 葉ノード、またはガード/空振り属性を持つノードにのみ意味を持つ（上記コメント参照）
  branchStats: ComboBranchStats | null;

  createdBy: string;
  createdAt: string;

  children: MoveNode[];

  /**
   * このノードが属する名前付きグループ（Character.namedComboGroups の id）。
   * 同じ groupId が分岐なしで連続するノード列は、木の表示上1個の折りたたみノード
   * （例:「コンボA」）にまとめられる。始動技違いで途中から同じ連携になるコンボを
   * 表現するための機能。詳細は src/lib/tree/groupView.ts を参照
   */
  groupId?: string;

  /**
   * 「OD版はレベル+1相当の性能になる」技（イングリッドのビーム等）で、実際にOD版を使ったか
   * どうか。技データの参照キーは、このノードのmoveNameに含まれるLv.番号+1の登録済みデータを
   * 参照するようになる（登録済みの最大Lv.の場合はそれ以上シフトしない。詳細は
   * src/utils/comboGaugeCalc.ts の calculateOdLevelConstraint / 経路計算参照）。
   * 木構造上のどのノードにも付けられる（末端に限らない。技データベース上、最小Lv.の技は
   * 通常版でしか存在せず、最大Lv.の技はOD版でしか存在しないため、UI側でLv.に応じて選択を
   * 制限する）
   */
  usesOD?: boolean;

  /**
   * 葉ノードでもガード/空振り属性でもないノードにも、任意で「コンボの情報」欄
   * （branchStats・自動計算ダメージ等）を表示・記録できるようにするフラグ。
   * 例: A→B→C→Dの経路で、あえてCで止めて別の行動をするケースを記録したい場合に使う
   * （trueにすると、Cが葉でなくてもコンボの情報欄が出るようになる。SideDrawerPanel参照）。
   * 未設定(false相当)なら従来通り葉ノード/ガード/空振りの時だけ表示する
   */
  recordsBranchStats?: boolean;

  /**
   * このノードの技が複数ヒット技（技データのMoveStats.isMultiHit）の場合に、実際に
   * 何段目が当たったか（1始まりの段番号の一覧）。例: 2段技のうち2段目しか
   * 当たらなかった場合は[2]、4段技のうち2〜3段目だけ当たった場合は[2, 3]を指定する。
   * 未設定または空配列なら全段当たったものとして扱う（従来通り）。ダメージ・Dゲージ・
   * SAゲージの自動計算（src/utils/comboGaugeCalc.ts）はこの段だけを合計に使う
   * （2026-08-28ユーザー指定：1〜最終段を並べて当たった段だけクリックする、
   * というシンプルな選び方にする）
   */
  hitIndices?: number[] | null;

  /**
   * 木のroot（始動技）ノードのみで意味を持つ。「汎用コンボ」＝複数の始動技から同じ続きに
   * つながるコンボをまとめて1本の木で表現するための機能。設定されている場合、このrootは
   * 実技ではなく「中攻撃」のようなラベルのプレースホルダとして扱われ、末端ごとの
   * `branchStats.startingMoveNames`で実際に使った始動技を選ぶまでダメージ・ゲージの
   * 自動計算は行わない（未入力のまま。src/utils/comboGaugeCalc.tsのresolvePath参照）。
   * ここに入るのは候補一覧（UIの選択肢）で、それ自体は計算に使わない。
   *
   * 各候補は「1つ以上のmoveNameから成る連続入力」（例:[['中P'], ['2中P'], ['J強K','強P']]）。
   * ジャンプ攻撃始動のように、汎用コンボの続きに入る前に必ず経由する技が2つ以上ある場合
   * （「J強K→強P→(汎用の続き)」）を表現するため、単一技だけでなく複数技の並びも
   * 1つの候補として登録できる（2026-08-30ユーザー指摘）。
   * 未設定・空配列なら従来通りrootを実技として扱う（後方互換）
   */
  startingMoveOptions?: string[][];

  /**
   * moveNameが「弱K/中K」のように「/」区切りで複数の行動を束ねたノード（わざわざ枝を
   * 分岐させるほどではない、選択の猶予がある行動。MoveNamePicker.tsxの「複数選択で
   * 束ねる」モード、SAの「SA1/SA2/SA3」束ね登録も同じ仕組み）で、実際に使った1つを
   * 記録する。技データの参照キーはnode.moveNameではなくこの値を使う
   * （comboGaugeCalc.tsのapplyBundledMoveLookup参照）。このノードが終端かどうかに
   * 関わらずノード自身が持つ（以前はComboBranchStats.resolvedSuperArtNameとして
   * 枝の終端限定で持っていたが、「分岐しない途中のノードでも束ねたい」という要望に
   * 対応するためノード自身に移した。束ねていないノードや未選択の間はnull
   * （2026-11-05ユーザー要望）
   */
  resolvedBundledMoveName?: string | null;

  /**
   * moveNameを「/」区切りで束ねた理由を自由記述で残すメモ（例:「性能は同じ」「どちらも
   * 置き攻め不可」）。「性能が同じ場合のみ束ねるべき」という運用ルールには強制力が無いため、
   * 束ねた本人が判断の根拠を書き残せるようにする。ノード全体のホバーと、サイドドロワーで
   * このノードを選択中の時に閲覧できる（specialNoteとは別の独立した項目。束ねていない
   * ノードでは意味を持たない）（2026-11-05ユーザー要望）
   */
  bundleNote?: string | null;
};

// ── 技ごとの基礎数値 ──────────────────────────────────────────────────────

/**
 * 技（の1段）が必殺技側へどこまでキャンセルできるかの分類（SA以外）。
 * SAへのキャンセル可否は別枠のMoveHitStats.cancelableSuperArtsで個別に持つ
 * （2026-10-20ユーザー指定で復活。下のcancelableSuperArts参照）。
 * - 全般: 必殺技・ラッシュなど何でもキャンセルできる
 * - 一部の必殺: 一部の必殺技へのみキャンセルできる
 * - 不可: キャンセルできない
 */
export type CancelType = '全般' | '一部の必殺' | '不可';

export const CANCEL_TYPES: CancelType[] = ['全般', '一部の必殺', '不可'];

/** SAのレベル。SA1/SA2/SA3はそのままそのキャラのSA技名（moveList）と一致する文字列 */
export type SuperArtLevel = 'SA1' | 'SA2' | 'SA3';

export const SUPER_ART_LEVELS: SuperArtLevel[] = ['SA1', 'SA2', 'SA3'];

/** 技1ヒットぶんの基礎数値 */
export type MoveHitStats = {
  damage: number | null;
  modifier: string; // 補正の自由記述（例:「始動補正20%＋コンボ補正20%」）。基本は空文字
  dGaugeGain: number | null;  // ヒット時のDゲージ回復量
  saGaugeGain: number | null; // SAゲージ回収量（SAだけ「消費量」として扱う。MoveStatsPage参照）
  dGaugeChip: number | null;  // ガードされた時に相手のDゲージを削る量
  dGaugeChipPunishCounter: number | null; // パニッシュカウンターでガードされた時に相手のDゲージを削る量（SAは「ヒット時」の削り量として扱う。それ以外でも枝のノードにpunishCounter属性が付いていれば同様にヒット時の削り量として加算される。MoveStatsPage・comboGaugeCalc.tsのcalculateBranchOpponentDGaugeChip参照）
  // コンボ補正で減っても、ダメージがこの割合(%)を下回らないという最低保証(SA3は50%等)。
  // 主にSA用だが型自体は全カテゴリ共通のMoveHitStatsに置く
  minDamageGuaranteePercent: number | null;
  // キャンセルラッシュ中にこの技をヒットさせた時のDゲージ回復量。SA以外は一律0として扱うため、
  // SA技だけ個別の値（SA1/2は0、SA3は通常時と異なる値、等）を登録する。null = 未入力
  dGaugeGainDuringRush: number | null;

  /**
   * この段（複数ヒット技なら段ごと、単発技ならhits[0]）の時点で必殺技側へどんな
   * キャンセルができるか（SAを除く）。2段技で両方の段からキャンセルできる、といった
   * ケースがあるため、hits配列の各段が独立に持てるようにしている
   * （MoveStatsPage.tsxで段ごとに編集する）。null = 未設定（不可と同じ扱い）。
   */
  cancelType: CancelType | null;
  /**
   * この段からキャンセルできるSAのレベル一覧（例:["SA2","SA3"]）。段ごとにSA1/SA2/SA3を
   * 個別にON/OFFできる（2026-10-20ユーザー指定）。SA3のみを対象に自動導出する運用を
   * 一度廃止していたが、SA3以外で締めるコンボも多いことと、SAを複数同時選択して1ノードへ
   * 束ねられるようになったことから、個別登録に戻した。MoveStats.cancelableSuperArtNamesは
   * 全段のこの値の和集合として自動導出される（cancelType.ts参照）
   */
  cancelableSuperArts: SuperArtLevel[];
};

/**
 * 技1つぶんの基礎数値（キャラごとに異なる）。将来的な自動ダメージ・ゲージ計算の
 * 足掛かりとして、まずは技マスタとは別に手入力させる。
 *
 * hitsは常に「1段目から順」の配列。isMultiHitがfalseの技は必ず1要素（技全体の数値）。
 * trueの技はヒット数ぶんの要素を持ち、コンボのノード側で「何段目から何段目まで当たったか」
 * を選ぶことで、そのノードのダメージ・ゲージ回収量を hits の該当区間の合計から自動計算できる
 * （ノード側の選択UIは別途実装。技が同じでも当たった段数はコンボごとに変わるため）。
 */
export type MoveStats = {
  isMultiHit: boolean;
  hits: MoveHitStats[];
  /**
   * この技からキャンセル可能なSA(superArt)の名前一覧（例:["SA3"]）。末端ノードの
   * 「コンボの情報」欄にある「SAで締める」選択肢は、このノードで実際に使っている技が
   * 対象のSAへキャンセル可能な場合だけ選べるようにする（実機の技によって当然キャンセル
   * 先が異なるため。技表を見ながらここで技ごとに登録する）。対象は特殊性能なしの単純な
   * SAのみ（finishingMoveOptionsと同じ制約。詳細はcomboGaugeCalc.tsとMoveStatsPage.tsx参照）
   */
  cancelableSuperArtNames: string[];
  /**
   * trueの場合、複数ヒット(isMultiHit)の各段は「同じ技が複数回ヒットしているだけ」として
   * 扱い、ダメージ補正の標準テーブルの段を1段目以降は消費しない（1段目と同じ%をそのまま
   * 使う。例: 強Kの1段目・2段目）。ターゲットコンボ（「4中K->強P」のように別々の技を
   * 繋いだもの）は、そのつなぎの各技が本当に別々にテーブルを消費するのが実機通りのため、
   * この項目に関わらず対象外（この技はisMultiHitではなくノードの技名側で表現する）。
   * 未設定(false相当)なら従来通り段ごとに個別消費する
   */
  sharesModifierAcrossHits: boolean;
};

/**
 * 技データベース。Characterからは独立させ、全キャラぶんを1つのオブジェクトとして
 * 個別にエクスポート・インポートできるようにする（コンボの保存とは別ファイル運用）。
 * キーはキャラID→技名。技名は木のノード上で使われるのと同じ文字列
 * （必殺技は「弱波動拳」のように強度込みの文字列。src/components/combo/MoveNamePicker.tsx 参照）。
 */
export type MoveStatsDatabase = Record<string, Record<string, MoveStats>>;

// ── コンボ木・キャラクター ──────────────────────────────────────────────────

/** 1本のコンボ木（森の中の1本） */
export type ComboTree = {
  id: string;
  label: string; // 「小P始動」のような木の名前
  root: MoveNode;
};

/** キャラごとの「名前付きグループ」カタログ（MoveNode.groupId が参照する） */
export type NamedComboGroup = {
  id: string;
  name: string;
  /**
   * 「特定状況限定」など、このグループの使い道を表す自由記述（未設定なら単独表示）。
   * グループ表示モードで、同じpurpose文字列を持つグループ同士は縦に積まず1つの横並び
   * ブロックにまとめて表示される。用途限定の小さなグループが増えるほど画面が縦に
   * 肥大化する問題を解消するための分類軸（2026-10-14ユーザー要望）
   */
  purpose?: string;
  /**
   * 「複数のグループを統合する」機能（グループタブ）で、「今回限り」を選んで作った
   * グループかどうか。trueの間は、折りたたみピル自体は通常のグループと同じように
   * 表示されるが（木の中で名前を解決する必要があるため、カタログ登録自体は行う）、
   * グループタブの一覧（グループ表示モード）には出てこない。「今後も使う」を選べば
   * このフィールド自体を付けない（2026-11-05ユーザー要望）
   */
  isTemporary?: boolean;
};

// ── 置き攻め（起き攻め） ──────────────────────────────────────────────────

/**
 * 置き攻めが実行できる位置。自由記述ではなく4択に固定する
 * （2026-10-09ユーザー指定：「どこでもできる」「端」「端以外」「キャラ限」のうちどれか）
 */
export type OkizemePosition = 'anywhere' | 'corner' | 'nonCorner' | 'characterSpecific';

export const OKIZEME_POSITIONS: OkizemePosition[] = ['anywhere', 'corner', 'nonCorner', 'characterSpecific'];

export const OKIZEME_POSITION_LABELS: Record<OkizemePosition, string> = {
  anywhere: 'どこでもできる',
  corner: '端',
  nonCorner: '端以外',
  characterSpecific: 'キャラ限',
};

export type OkizemeFrameRating = {
  minFrame: number;
  maxFrame: number; // minFrameと同値なら単一フレーム
  rating: Rating5 | null;
};

export type OkizemeStats = {
  position: OkizemePosition | null;
  /**
   * 技を実行する側の有利フレームの範囲を、複数の帯（それぞれ独立した評価つき）で登録する。
   * 1つの技が「有利フレームのある範囲内なら繋がり、範囲内でも結果の質が変わる」ケース
   * （例: 持続6Fの技が入力側+7~+12Fの幅で繋がり、+12Fに近いほど質が良い）に対応するため、
   * 単一のrequiredPlusFrame/evaluationRatingペアを廃止し配列化した（2026-10-13ユーザー要望）。
   * 並び順は保存時の入力順をそのまま保持する（表示時はsortFrameRatingsForDisplayで
   * maxFrame降順に並べ替える）。帯が重複登録された場合はfindMatchingFrameRatingが配列の
   * 先頭側を優先する（重複のバリデーションは行わない）
   */
  frameRatings: OkizemeFrameRating[];
};

/**
 * 置き攻めの木の1ノード。MoveNodeとは別の型にする（技マスタ由来のmoveName・コンボ専用の
 * attributes等は持たない。状況・択の名前はlabelへ自由記述する）。
 * {id, children} を満たすため、src/lib/tree の木構造エンジン（レイアウト計算・ドラッグ操作・
 * コネクタ描画・展開アニメーション）はMoveNodeと同じ実装をジェネリックに再利用できる
 */
export type OkizemeNode = {
  id: string;
  label: string; // 状況・択の名前（例:「投げ」「中足払い重ね」）。自由記述
  specialNote: string;
  stats: OkizemeStats;
  createdBy: string;
  createdAt: string;
  children: OkizemeNode[];
  // 名前付きグループ（Character.namedOkizemeGroups）の一員なら、そのグループのid。
  // 同じgroupIdを持つノードが連続する区間がまとめて1つの折りたたみピルとして表示される
  // （MoveNode.groupIdと同じ考え方。2026-10-13ユーザー要望：複数の分岐を1つのノードに
  // まとめて管理したい）
  groupId?: string;
};

/** 1本の置き攻め木（森の中の1本。Character.okizemeTreesの要素） */
export type OkizemeTree = {
  id: string;
  label: string; // 「後ろ投げ」のような木の名前
  root: OkizemeNode;
};

export type Character = {
  id: string;
  name: string;
  // 未設定の間はキャラ選択画面で name をそのままアイコン代わりに表示する
  imageUrl: string | null;
  moveList: MoveDefinition[];
  comboTrees: ComboTree[];
  namedComboGroups: NamedComboGroup[];
  // キャラクター横断で共有する置き攻めライブラリ（コンボ木とは独立した森）。
  // 2026-10-09ユーザー要望：コンボごとに置き攻めを再登録せずに済むよう、置き攻めだけを
  // まとめて登録し、各コンボの末端ノードからは選択するだけにしたい
  okizemeTrees: OkizemeTree[];
  // 置き攻め木の名前付きグループのカタログ（OkizemeNode.groupId が参照する）。
  // NamedComboGroup型（{id,name}）をそのまま再利用する（フィールド自体にコンボ固有の
  // 内容が無いため。2026-10-13ユーザー要望）
  namedOkizemeGroups: NamedComboGroup[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};
