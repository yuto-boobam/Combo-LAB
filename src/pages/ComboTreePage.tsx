// src/pages/ComboTreePage.tsx
// コンボの木を表示・編集する画面（企画書7〜9ページ）。
// キャンバスの構造（レイアウト計算・パン・ズーム・接続線）はRootedのTreePage.tsxを踏襲するが、
// ノードは円形（MoveNodeCircle）で、追加はTab/Enterではなく常時表示のサイドドロワー経由。
//
// 1キャラは始動技ごとに複数の木（森）を持つ。すべての木は1本ずつのカード画面に分けず、
// この1つのキャンバス内に縦に並べて同時表示する（木ごとにラベルを付けて見分ける）。

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAppStore, useVisibleCharacters } from '../store';
import Header from '../components/Header';
import { MoveNodeCircle } from '../components/MoveNodeCircle';
import { GroupPillNode } from '../components/GroupPillNode';
import { NodeDragGhost } from '../components/NodeDragGhost';
import { PencilIcon } from '../components/icons/PencilIcon';
import { SideDrawerPanel } from '../components/combo/SideDrawerPanel';
import { ComboRankingList } from '../components/combo/ComboRankingList';
import { OkizemeTreeView } from '../components/okizeme/OkizemeTreeView';
import { hasGuestSeenTutorial } from '../utils/guestTutorialSession';
import type { ComboTree, MoveNode } from '../types';
import { resolveBorderColorKind, NODE_LINE_COLOR_VAR } from '../utils/nodeVisualStyle';
import { findNodeInComboTrees } from '../utils/comboTreeSearch';
import { startNodeDrag } from '../utils/nodeDragController';
import { nodeWidthFor, GROUP_PILL_WIDTH } from '../utils/nodeSizing';
import { buildMoveCommandLookup, resolveCommandIconDisplay, type ResolvedMoveRow } from '../utils/moveCommandDisplay';
import { resolveDisplayLabel } from '../utils/textDisplay';
import { parseStarterMoveOptionsText, serializeStarterMoveOptions } from '../utils/starterMoveOptions';
import { TUTORIAL_CHARACTER_ID } from '../data/tutorialCharacter';
import {
  computeTreeLayout,
  isNodeExpanded,
  useNodeHeights,
  useTreeExpandAnimation,
  buildParentMap,
  buildGroupView,
  findGroupOccurrences,
  ConnectionsOverlay,
  type DropZoneSpec,
  type GroupOccurrence,
  type GroupPillMeta,
  type NodePosition,
  type TreeColumn,
  type TreeLayout,
} from '../lib/tree';
import {
  TREE_LAYOUT_CONFIG,
  CANVAS_PADDING,
  DRAWER_WIDTH,
  TREE_BLOCK_GAP,
  GROUP_ROW_GAP,
  EXIT_TRANSITION_MS,
  MIN_ZOOM,
  MAX_ZOOM,
  ZOOM_STEP,
} from './ComboTreePage.config';

// 木をまたいでも接続線・ドロップ先を判別できるよう、どの木に属するかをタグ付けする
type TaggedColumn = TreeColumn<MoveNode> & { treeId: string };
type TaggedDropZone = DropZoneSpec & { treeId: string };

/** 接続線（親→子）は、子ノード自身の枠線色（カウンター/パニッシュカウンター/ラッシュ属性、またはキャンセルラッシュ技名）に合わせる */
function getBranchLineColor(_column: TreeColumn<MoveNode>, childNode: MoveNode): string {
  return NODE_LINE_COLOR_VAR[resolveBorderColorKind(childNode.moveName, childNode.attributes)];
}

type TreeBlock = {
  tree: ComboTree;
  viewRoot: MoveNode;
  offsetY: number;
  columns: TaggedColumn[];
};

const { cardWidth: NODE_WIDTH, rootWidth: ROOT_WIDTH } = TREE_LAYOUT_CONFIG;

// 汎用コンボの木の見出し（TreeBlockHeader）は、ラベルの下に対象の始動技一覧をもう1行
// 表示する分だけ余分に縦の高さを使う（2026-08-30ユーザー要望）。木同士の積み上げ位置
// （forest useMemo）とヘッダー自身のtopオフセットの両方で同じ値を使い、前の木のヘッダーと
// 重ならないようにする
const GENERIC_STARTER_LIST_ROW_HEIGHT = 16;

function shiftPositions(
  positions: Map<string, NodePosition>,
  offsetY: number,
  // グループ表示モードで、同じ用途のグループを横並びにする時だけ使う（2026-10-14ユーザー要望）
  offsetX = 0,
): Map<string, NodePosition> {
  const shifted = new Map<string, NodePosition>();
  positions.forEach((pos, id) => shifted.set(id, { ...pos, x: pos.x + offsetX, y: pos.y + offsetY }));
  return shifted;
}

// computeTreeLayoutへ渡すノードごとの幅の上書き。特殊記入があるノードや
// グループピル（pillIds）は広めの値を返すため、木のレイアウト計算と実際の
// 見た目（MoveNodeCircle/GroupPillNode）がズレないようにする
// commandLookupを渡すと（＝コマンド表示モード中）、MoveNodeCircle.tsxが実際に表示する
// アイコンと同じ内容から幅を見積もる。技名ベースの計算のままレイアウトしてしまうと、
// 実際の描画（アイコンの折り返し）とズレてノードが縦に伸びてしまう
// （2026-11-01ユーザー指摘：コマンド表示時にノードサイズが変わらず縦に伸びている）
function collectNodeWidths(
  node: MoveNode,
  widths: Record<string, number>,
  pillIds?: Set<string>,
  commandLookup?: Map<string, ResolvedMoveRow> | null,
): void {
  const commandIcon = commandLookup ? resolveCommandIconDisplay(node.moveName, commandLookup) : null;
  widths[node.id] = pillIds?.has(node.id) ? GROUP_PILL_WIDTH : nodeWidthFor(node, commandIcon);
  node.children.forEach((child) => collectNodeWidths(child, widths, pillIds, commandLookup));
}

export function ComboTreePage() {
  const characters = useVisibleCharacters();
  const isGuest = useAppStore((state) => state.isGuest);
  const selectedCharacterId = useAppStore((state) => state.selectedCharacterId);
  const goToCharacterSelect = useAppStore((state) => state.goToCharacterSelect);
  const selectCharacter = useAppStore((state) => state.selectCharacter);
  const hasSeenTutorialIntro = useAppStore((state) => state.hasSeenTutorialIntro);
  const markTutorialIntroSeen = useAppStore((state) => state.markTutorialIntroSeen);
  const collapsedNodeIds = useAppStore((state) => state.collapsedNodeIds);
  const toggleNodeExpanded = useAppStore((state) => state.toggleNodeExpanded);
  const selectedNodeId = useAppStore((state) => state.selectedNodeId);
  const selectNode = useAppStore((state) => state.selectNode);
  const deleteComboTree = useAppStore((state) => state.deleteComboTree);
  const moveComboTree = useAppStore((state) => state.moveComboTree);
  const renameComboTree = useAppStore((state) => state.renameComboTree);
  const setComboTreeStarterMoveOptions = useAppStore((state) => state.setComboTreeStarterMoveOptions);
  const copyModeAnchorId = useAppStore((state) => state.copyModeAnchorId);
  const copySelectedIds = useAppStore((state) => state.copySelectedIds);
  const toggleCopySelection = useAppStore((state) => state.toggleCopySelection);
  const groupModeActive = useAppStore((state) => state.groupModeActive);
  const groupModeAnchorId = useAppStore((state) => state.groupModeAnchorId);
  const groupSelectedIds = useAppStore((state) => state.groupSelectedIds);
  const setGroupModeAnchor = useAppStore((state) => state.setGroupModeAnchor);
  const setGroupSelectedIds = useAppStore((state) => state.setGroupSelectedIds);
  const expandedGroupIds = useAppStore((state) => state.expandedGroupIds);
  const toggleGroupExpanded = useAppStore((state) => state.toggleGroupExpanded);
  const collapseAllGroups = useAppStore((state) => state.collapseAllGroups);
  const renameComboGroup = useAppStore((state) => state.renameComboGroup);
  const setComboGroupPurpose = useAppStore((state) => state.setComboGroupPurpose);
  const matchModeAnchorId = useAppStore((state) => state.matchModeAnchorId);
  const setMatchSelectedIds = useAppStore((state) => state.setMatchSelectedIds);
  const matchedAnchorIds = useAppStore((state) => state.matchedAnchorIds);
  const startEditingMatch = useAppStore((state) => state.startEditingMatch);
  const copyGroupToClipboard = useAppStore((state) => state.copyGroupToClipboard);
  const groupMergeSelectedIds = useAppStore((state) => state.groupMergeSelectedIds);
  const toggleGroupMergeSelection = useAppStore((state) => state.toggleGroupMergeSelection);
  const clearGroupMergeSelection = useAppStore((state) => state.clearGroupMergeSelection);
  const confirmGroupMerge = useAppStore((state) => state.confirmGroupMerge);
  const startGroupSync = useAppStore((state) => state.startGroupSync);
  const replaceModeAnchorId = useAppStore((state) => state.replaceModeAnchorId);
  const cancelCopyMode = useAppStore((state) => state.cancelCopyMode);
  const cancelGroupMode = useAppStore((state) => state.cancelGroupMode);
  const cancelMatchMode = useAppStore((state) => state.cancelMatchMode);
  const cancelReplaceSelection = useAppStore((state) => state.cancelReplaceSelection);
  const commandDisplayMode = useAppStore((state) => state.commandDisplayMode);
  const toggleCommandDisplayMode = useAppStore((state) => state.toggleCommandDisplayMode);

  const character = useMemo(
    () => characters.find((item) => item.id === selectedCharacterId) ?? null,
    [characters, selectedCharacterId],
  );

  const trees = useMemo(() => character?.comboTrees ?? [], [character]);

  // コマンド表示モード中だけ、木のレイアウト計算（nodeWidthFor）にも実際に表示される
  // アイコン内容を渡せるよう、ここで1回だけ技名→コマンドの対応表を作る
  // （MoveNodeCircle.tsx側も同じ内容を自前で解決して描画する。2026-10-31ユーザー要望）
  const commandLookup = useMemo(
    () => (commandDisplayMode && character ? buildMoveCommandLookup(character.moveList) : null),
    [commandDisplayMode, character],
  );

  // チュートリアル用キャラクターだけ、ゲストモードでも編集できるようにする例外
  // （それ以外のキャラはゲスト＝閲覧専用のまま。詳細はTUTORIAL_CHARACTER_ID参照）
  const isReadOnly = isGuest && character?.id !== TUTORIAL_CHARACTER_ID;

  // ── コピーモード: 起点ノード＋その子孫だけが選択候補になる
  const copyCandidateIds = useMemo(() => {
    if (!copyModeAnchorId) return null;

    const anchorNode = findNodeInComboTrees(trees, copyModeAnchorId)?.node ?? null;
    if (!anchorNode) return null;

    const ids = new Set<string>();
    const collect = (node: MoveNode) => {
      ids.add(node.id);
      node.children.forEach(collect);
    };
    collect(anchorNode);
    return ids;
  }, [trees, copyModeAnchorId]);

  const copySelectedSet = useMemo(() => new Set(copySelectedIds), [copySelectedIds]);

  // ── グループ化モード: 起点から分岐のない一本道だけが選択候補になる
  const groupChainIds = useMemo(() => {
    if (!groupModeAnchorId) return null;

    const anchorNode = findNodeInComboTrees(trees, groupModeAnchorId)?.node ?? null;
    if (!anchorNode) return null;

    const chain: string[] = [];
    let cursor: MoveNode | null = anchorNode;
    while (cursor) {
      chain.push(cursor.id);
      cursor = cursor.children.length === 1 ? cursor.children[0] : null;
    }
    return chain;
  }, [trees, groupModeAnchorId]);

  const groupCandidateIds = useMemo(
    () => (groupChainIds ? new Set(groupChainIds) : null),
    [groupChainIds],
  );

  const groupSelectedSet = useMemo(() => new Set(groupSelectedIds), [groupSelectedIds]);

  const groupMergeSelectedSet = useMemo(() => new Set(groupMergeSelectedIds), [groupMergeSelectedIds]);

  const expandedGroupSet = useMemo(() => new Set(expandedGroupIds), [expandedGroupIds]);

  // ── 一致検索モード: 起点から分岐のない一本道だけが選択候補になる（グループ化モードと同じ考え方）
  const matchChainIds = useMemo(() => {
    if (!matchModeAnchorId) return null;

    const anchorNode = findNodeInComboTrees(trees, matchModeAnchorId)?.node ?? null;
    if (!anchorNode) return null;

    const chain: string[] = [];
    let cursor: MoveNode | null = anchorNode;
    while (cursor) {
      chain.push(cursor.id);
      cursor = cursor.children.length === 1 ? cursor.children[0] : null;
    }
    return chain;
  }, [trees, matchModeAnchorId]);

  const matchCandidateIds = useMemo(
    () => (matchChainIds ? new Set(matchChainIds) : null),
    [matchChainIds],
  );

  // ── 誘導ガイド（チュートリアルキャラクター限定）: 「①ドロワーを開く」→「②ダメージ自動計算
  // ノードをクリックする」→「③コンボの情報を開く」→「④計算式を開く」→「⑤グループ化した
  // 箇所を展開する」の5段階を順番に見せる。
  // 各ステップのハイライト自体はComboTreePage(ドロワー開閉ボタン・②のノード)とSideDrawerPanel
  // (コンボの情報欄・計算式ボタン)それぞれの持ち場で描くが、「今どの段階か」はここで一元管理する。
  // handleNodeClickより前で宣言する必要がある（useCallbackの依存配列がここを参照するため）
  // 'intro'はガイド開始前に「このツールが何をするものか」を一言説明する導入ステップ
  // （2026-08-30ユーザー要望：手順だけ見せてもツール自体の価値が伝わらない、との指摘）。
  // 'expandGroup'は④計算式を開いた後、⑤グループ化した箇所を実際にクリックして展開させる
  // ステップ（同日、実例を見るボタンの前にもう一手順操作させたいというユーザー要望で追加）
  type TutorialGuideStep =
    | 'intro'
    | 'openDrawer'
    | 'clickDamageNode'
    | 'openComboInfo'
    | 'openFormula'
    | 'expandGroup'
    | 'done';
  // 誘導ガイドを強制するのは「まだ一度も最後まで見ていない」時だけにする。ログイン済み
  // アカウントはstore側(hasSeenTutorialIntro、localStorageへ永続化)、ゲストはタブを
  // 閉じるまでのsessionStorage(guestTutorialSession.ts)で判定を分ける
  // （2026-08-31ユーザー指定）。「もう一度行う」はキャラクター選択画面の「使い方ガイド」
  // カードから行う（CharacterSelectPage.tsx参照。resetTutorial()で既視フラグを解除した
  // 上でこのページへ新規に遷移してくるため、この初期値計算だけで'intro'へ戻る。
  // 2026-11-05ユーザー要望：チュートリアルの再挑戦導線はコンボ画面ではなくキャラクター
  // 選択画面だけに置くべき、という指摘を受けてこのページからは「チュートリアル」
  // ボタン自体を削除した）
  const alreadySeenTutorial = isGuest ? hasGuestSeenTutorial() : hasSeenTutorialIntro;
  const [tutorialGuideStep, setTutorialGuideStep] = useState<TutorialGuideStep>(() =>
    character?.id === TUTORIAL_CHARACTER_ID && !alreadySeenTutorial ? 'intro' : 'done',
  );

  // 誘導ガイドの実例キャラクター。全ステップ完了後、下の画面遷移ボタンからここへ飛ばす。
  // 今後ステップが増えても判定は変わらず「tutorialGuideStep === 'done'」の1箇所だけを見ればよい
  const tutorialExampleCharacterId = 'ryu';

  // 誘導ガイドが最後まで到達したら「見た」と記録する。以後このアカウント/セッションでは
  // 自動的には出さず、後述の「チュートリアル」ボタンから手動で再挑戦できるだけにする
  useEffect(() => {
    if (character?.id === TUTORIAL_CHARACTER_ID && tutorialGuideStep === 'done') {
      markTutorialIntroSeen();
    }
  }, [character?.id, tutorialGuideStep, markTutorialIntroSeen]);

  // ⑤完了後の締めの説明（「グループ化や一覧表示など...」）を、'intro'と同じ中央ポップアップで
  // 一度だけ見せる。実際の操作場所（グループ展開）に近い画面中央付近で説明すべき、閉じても
  // 実例ボタン自体は別途キャンバス側に残しておくべき、という指摘を受けて分離した
  // （2026-08-31ユーザー指摘。以前はボタンと一体の右下floating表示だった）。
  // 2ページ構成: 1ページ目は今の操作(情報確認)の振り返り、2ページ目は「このチュートリアル
  // ページでは自由にコンボを追加できる」という案内。1ページ目は＞ボタンで進むだけで閉じられず、
  // 2ページ目に着いて初めて「閉じる」が現れる（同日ユーザー指定）
  const [closingMessagePage, setClosingMessagePage] = useState<1 | 2>(1);
  // 既にガイドを見終えている(alreadySeenTutorial)なら、tutorialGuideStepは最初から
  // 'done'で始まるため、この初期値をfalse固定のままにすると再訪のたびに毎回この
  // ポップアップだけ出てしまう不具合になる（2026-08-31ユーザー指摘）。既視済みなら
  // 最初から表示済み扱いにしておく。手動リセット時はhandleConfirmTutorialRestartが
  // 明示的にfalseへ戻す
  const [isClosingMessageDismissed, setIsClosingMessageDismissed] = useState(alreadySeenTutorial);

  // ②「ダメージは自動計算」の木にある、自動計算の説明文付きの末端ノード
  // （tutorialCharacter.tsのtreeDamage: 500ダメージ→500ダメージ→500ダメージ、の3つ目）
  const tutorialDamageTargetNodeId = useMemo(() => {
    if (character?.id !== TUTORIAL_CHARACTER_ID) return null;
    const damageTree = trees.find((tree) => tree.label === '②ダメージは自動計算');
    return damageTree?.root.children[0]?.children[0]?.id ?? null;
  }, [character, trees]);

  // ⑤「グループ化(始動A)」の木にある、グループ区間の先頭ノード（クリックで展開できるピル）
  // （tutorialCharacter.tsのtreeGroupA: 始動A→共通1(groupId)→共通2(groupId)→Aの続き）
  const tutorialGroupTree = useMemo(() => {
    if (character?.id !== TUTORIAL_CHARACTER_ID) return null;
    return trees.find((tree) => tree.label === '③グループ化(始動A)') ?? null;
  }, [character, trees]);
  const tutorialGroupTargetNodeId = tutorialGroupTree?.root.children[0]?.id ?? null;

  const handleNodeClick = useCallback(
    (nodeId: string) => {
      // ステップ2でガイド対象ノードをクリックしたら、副作用(useEffect)ではなくこの
      // クリックイベント自体をきっかけに次のステップへ進める
      if (tutorialGuideStep === 'clickDamageNode' && nodeId === tutorialDamageTargetNodeId) {
        setTutorialGuideStep('openComboInfo');
      }

      if (copyModeAnchorId) {
        if (copyCandidateIds?.has(nodeId)) toggleCopySelection(nodeId);
        return;
      }
      if (groupModeActive) {
        if (!groupModeAnchorId) {
          // 次の枝の起点待ち。分岐の有無に関わらずどのノードでも起点にできる
          setGroupModeAnchor(nodeId);
          return;
        }
        if (groupChainIds && groupModeAnchorId !== nodeId && groupCandidateIds?.has(nodeId)) {
          const index = groupChainIds.indexOf(nodeId);
          setGroupSelectedIds(groupChainIds.slice(1, index + 1));
        }
        return;
      }
      if (matchModeAnchorId) {
        if (matchChainIds && matchModeAnchorId !== nodeId && matchCandidateIds?.has(nodeId)) {
          const index = matchChainIds.indexOf(nodeId);
          setMatchSelectedIds(matchChainIds.slice(1, index + 1));
        }
        return;
      }
      if (matchedAnchorIds?.includes(nodeId)) {
        // 一致箇所の一覧に含まれるノードをクリックしたら、編集前スナップショットを取って選択する
        startEditingMatch(nodeId);
        return;
      }
      selectNode(nodeId);
    },
    [
      tutorialGuideStep,
      tutorialDamageTargetNodeId,
      copyModeAnchorId,
      copyCandidateIds,
      toggleCopySelection,
      groupModeActive,
      groupModeAnchorId,
      groupChainIds,
      groupCandidateIds,
      setGroupModeAnchor,
      setGroupSelectedIds,
      matchModeAnchorId,
      matchChainIds,
      matchCandidateIds,
      setMatchSelectedIds,
      matchedAnchorIds,
      startEditingMatch,
      selectNode,
    ],
  );

  // ── 画面比率（ズーム）。デフォルトは100%のまま
  // （ノードが大きすぎる問題はズームではなくノード自体の寸法を縮小して対応。nodeSizing.ts参照）
  const [zoom, setZoom] = useState(1);

  // ── サイドドロワーの開閉。長く続くコンボを画面いっぱいに見たい時に閉じられるようにする。
  // まだ1つもコンボの木を登録していない時だけ、始動技の入力を促すため自動で開いた
  // 状態から始める。既にコンボがある場合は木を広く見られるよう閉じた状態から始める
  // （チュートリアル用キャラクターは最初から用意されたコンボがあるため、このルールの
  // ままで自然に閉じた状態になり、「クリックして開く」を体験してもらう導線もそのまま成立する）
  // （2026-09-15ユーザー指摘：既にコンボがある時までドロワーが自動で開いてしまう不具合）
  const [isDrawerOpen, setIsDrawerOpen] = useState(() => trees.length === 0);

  // ──「コンボ」か「置き攻め」か。キャラクター単位のデータセット切り替え（既存の
  // treeViewMode「コンボ／グループ」タブ＋単独の「コンボデータ一覧」ボタンとは別軸で、
  // 置き攻めはコンボ木とは
  // 独立した森(Character.okizemeTrees)を持つため、comboTreesの表示モードではなく
  // データセットそのものを切り替える。2026-10-09ユーザー要望）
  const [libraryMode, setLibraryMode] = useState<'combo' | 'okizeme'>('combo');

  // ── コンボ/グループ表示モードの切り替え。「グループ」は名前付きグループの
  // 全出現箇所だけを一覧する読み取り中心のビュー（実データはcomboTreesのまま）
  const [treeViewMode, setTreeViewMode] = useState<'combo' | 'group' | 'list'>('combo');

  // グループ表示モードの「コピー開始」「ジャンプ」ボタンで、コンボ表示モードへ
  // 切り替えた直後に該当ノードまでスクロールするための予約
  const [pendingJumpNodeId, setPendingJumpNodeId] = useState<string | null>(null);

  // サイドパネルの「ここからコピー開始」「ここからグループ化開始」「ここから一致箇所を探す」は
  // グループタブでノードを選択した状態からも押せてしまうが、これらのモードの操作（続く枝の
  // クリックによる選択）はコンボタブの木でしか成立しない（グループタブのノードクリックは
  // 単純な選択のみで、モードの選択状態には反映されない）。そのため、いずれかのモードが
  // 始まったら強制的にコンボタブへ切り替える（グループタブに取り残されて操作不能になる不具合の修正）
  useEffect(() => {
    if (treeViewMode === 'combo') return;
    if (copyModeAnchorId || groupModeActive || matchModeAnchorId || replaceModeAnchorId) {
      setTreeViewMode('combo');
    }
  }, [treeViewMode, copyModeAnchorId, groupModeActive, matchModeAnchorId, replaceModeAnchorId]);

  // グループ画面で複数のグループ（の特定の出現箇所）を選んで統合するための選択モード。
  // 「グループを統合する」ボタンを押している間だけ各グループ名の横にチェックボックスが
  // 現れる（2026-11-05ユーザー要望：普段は隠れていて邪魔にならない、押した時だけ選択
  // 操作に入れる形にしたい）
  const [isGroupMergeSelectMode, setIsGroupMergeSelectMode] = useState(false);

  // 上記の自動切り替えがある間は「グループ」「一覧」タブを押しても即座にコンボタブへ
  // 戻されてしまい、ボタンが反応しないように見える。タブを明示的に押した時は、その意思を
  // 優先して進行中のモードをキャンセルしてから切り替える
  const handleTreeViewModeChange = useCallback(
    (mode: 'combo' | 'group' | 'list') => {
      if (mode !== 'combo') {
        if (copyModeAnchorId) cancelCopyMode();
        if (groupModeActive) cancelGroupMode();
        if (matchModeAnchorId) cancelMatchMode();
        if (replaceModeAnchorId) cancelReplaceSelection();
      }
      if (mode !== 'group' && isGroupMergeSelectMode) {
        setIsGroupMergeSelectMode(false);
        clearGroupMergeSelection();
      }
      setTreeViewMode(mode);
    },
    [
      copyModeAnchorId,
      groupModeActive,
      matchModeAnchorId,
      replaceModeAnchorId,
      isGroupMergeSelectMode,
      cancelCopyMode,
      cancelGroupMode,
      cancelMatchMode,
      cancelReplaceSelection,
      clearGroupMergeSelection,
    ],
  );

  useEffect(() => {
    if (treeViewMode !== 'combo' || !pendingJumpNodeId) return;

    const id = pendingJumpNodeId;
    const raf = requestAnimationFrame(() => {
      document.getElementById(`node-${id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'center',
      });
      setPendingJumpNodeId(null);
    });

    return () => cancelAnimationFrame(raf);
  }, [treeViewMode, pendingJumpNodeId]);

  const jumpToNodeInComboView = useCallback(
    (nodeId: string) => {
      setTreeViewMode('combo');
      selectNode(nodeId);
      setPendingJumpNodeId(nodeId);
    },
    [selectNode],
  );

  // グループ画面の「ここからコピー開始」は、通常のコピーモード（範囲を手動選択）を
  // 経由せず、そのグループ全体（分岐を含む）を即座にクリップボードへコピーする。
  // 手動選択の必要が無くなったためコンボタブへの切り替えもしない
  // （2026-08-28ユーザー要望：グループ画面のコピーは常にグループ全体をコピーする）
  const copyGroupFromGroupView = useCallback(
    (nodeId: string) => {
      if (!selectedCharacterId) return;
      copyGroupToClipboard(selectedCharacterId, nodeId);
    },
    [selectedCharacterId, copyGroupToClipboard],
  );

  // グループ画面から「このグループを編集して一括反映」を押した時の入り口。他の出現箇所の
  // 検索・編集前スナップショットの取得をまとめて済ませ、サイドドロワーを開く（startGroupSync
  // 参照。2026-08-28ユーザー要望：グループ画面→自由に技を付け足す→他の一致箇所に反映、
  // という流れを1クリックで開始する）。サイドドロワー自体はtreeViewModeに関わらず同じ
  // selectedNodeIdを見て描画されるため、コンボタブへ切り替えなくてもグループ画面に
  // 留まったまま編集〜一括反映まで完結できる（2026-10-21ユーザー要望：グループ内でも
  // サイドドロワーから編集できるようにしたい）
  const startGroupSyncFromGroupView = useCallback(
    (nodeId: string) => {
      if (!selectedCharacterId) return;
      startGroupSync(selectedCharacterId, nodeId);
      setIsDrawerOpen(true);
    },
    [selectedCharacterId, startGroupSync],
  );

  // グループ画面で複数のグループ（の特定の出現箇所）を選んで統合し、新しい1つのグループに
  // まとめてクリップボードへ入れる機能。「グループを統合する」ボタンを押している間だけ
  // 各グループ名の横にチェックボックスが現れる（2026-11-05ユーザー要望：普段は隠れていて
  // 邪魔にならない、押した時だけ選択操作に入れる形にしたい）
  const toggleGroupMergeSelectMode = useCallback(() => {
    setIsGroupMergeSelectMode((active) => {
      if (active) clearGroupMergeSelection();
      return !active;
    });
  }, [clearGroupMergeSelection]);

  // 確定後はサイドドロワーを開き、現れるクリップボードプレビューをそのままドラッグ＆
  // ドロップで挿入できるようにする
  const confirmGroupMergeFromGroupView = useCallback(
    (name: string, isReusable: boolean) => {
      if (!selectedCharacterId) return;
      confirmGroupMerge(selectedCharacterId, name, isReusable);
      setIsGroupMergeSelectMode(false);
      setIsDrawerOpen(true);
    },
    [selectedCharacterId, confirmGroupMerge],
  );

  // ── ドラッグで画面を動かす（パン）
  const scrollRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const handleCanvasMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.button !== 0) return;

      const scrollEl = scrollRef.current;
      if (!scrollEl) return;

      panStateRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        scrollLeft: scrollEl.scrollLeft,
        scrollTop: scrollEl.scrollTop,
      };
      setIsPanning(true);

      const previousUserSelect = document.body.style.userSelect;
      document.body.style.userSelect = 'none';

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const panState = panStateRef.current;
        const scrollTarget = scrollRef.current;
        if (!panState || !scrollTarget) return;

        scrollTarget.scrollLeft = panState.scrollLeft - (moveEvent.clientX - panState.startX);
        scrollTarget.scrollTop = panState.scrollTop - (moveEvent.clientY - panState.startY);
      };

      const handleMouseUp = () => {
        panStateRef.current = null;
        setIsPanning(false);
        document.body.style.userSelect = previousUserSelect;
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [],
  );

  // ── ノードごとの開閉状態（木をまたいでもノードIDは一意なので共通のSetでよい）
  const collapsedSet = useMemo(() => new Set(collapsedNodeIds), [collapsedNodeIds]);

  const nodeHeights = useNodeHeights(zoom);

  const groupNameById = useMemo(
    () => new Map((character?.namedComboGroups ?? []).map((group) => [group.id, group.name])),
    [character],
  );

  // グループ表示モードで、同じ用途のグループを1ブロックにまとめるための参照（2026-10-14ユーザー要望）
  const groupPurposeById = useMemo(
    () => new Map((character?.namedComboGroups ?? []).map((group) => [group.id, group.purpose])),
    [character],
  );
  // 用途の入力時にこれまで使った用途をサジェストできるようにする（datalist用）
  const existingGroupPurposes = useMemo(
    () =>
      Array.from(
        new Set(
          (character?.namedComboGroups ?? [])
            .map((group) => group.purpose)
            .filter((purpose): purpose is string => Boolean(purpose)),
        ),
      ),
    [character],
  );

  // ── すべての木を縦に積み上げて1つのキャンバスにする。
  // 各木は描画直前に buildGroupView で「表示用の木」に変換してからレイアウト計算に渡す
  // （折りたたまれたグループ区間を1個の合成ノードに差し替える。実データには一切手を入れない）
  const forest = useMemo(() => {
    let cursorY = 0;
    let maxWidth = 0;
    const blocks: TreeBlock[] = [];
    const positions = new Map<string, NodePosition>();
    const dropZones: TaggedDropZone[] = [];
    const parentOf = new Map<string, string>();
    const pillMetaById = new Map<string, GroupPillMeta>();
    const expandedGroupStartMetaById = new Map<string, GroupPillMeta>();

    trees.forEach((tree) => {
      const groupView = buildGroupView(tree.root, groupNameById, expandedGroupSet);
      const viewRoot = groupView.viewRoot;
      groupView.pillMetaById.forEach((meta, id) => pillMetaById.set(id, meta));
      groupView.expandedGroupStartMetaById.forEach((meta, id) => expandedGroupStartMetaById.set(id, meta));

      const nodeWidths: Record<string, number> = {};
      collectNodeWidths(viewRoot, nodeWidths, new Set(groupView.pillMetaById.keys()), commandLookup);
      const layout = computeTreeLayout(viewRoot, collapsedSet, nodeHeights, TREE_LAYOUT_CONFIG, nodeWidths);

      const columns: TaggedColumn[] = [];
      const visit = (node: MoveNode, depth: number) => {
        if (node.children.length === 0) return;
        if (!isNodeExpanded(node, collapsedSet)) return;

        columns.push({ parentId: node.id, nodes: node.children, depth, treeId: tree.id });
        for (const child of node.children) {
          visit(child, depth + 1);
        }
      };
      visit(viewRoot, 0);

      // 汎用コンボの木は見出しがもう1行分高くなるため、その分だけ手前に余白を確保する
      // （前の木のヘッダーと重ならないように。TreeBlockHeaderの同名定数と揃えること）
      if ((tree.root.startingMoveOptions?.length ?? 0) > 0) {
        cursorY += GENERIC_STARTER_LIST_ROW_HEIGHT;
      }

      const offsetY = cursorY;
      shiftPositions(layout.positions, offsetY).forEach((pos, id) => positions.set(id, pos));
      layout.dropZones.forEach((dropZone) =>
        dropZones.push({ ...dropZone, y: dropZone.y + offsetY, treeId: tree.id }),
      );
      buildParentMap(viewRoot).forEach((parentId, id) => parentOf.set(id, parentId));

      blocks.push({ tree, viewRoot, offsetY, columns });
      maxWidth = Math.max(maxWidth, layout.width);
      cursorY += layout.height + TREE_BLOCK_GAP;
    });

    const totalHeight = blocks.length > 0 ? cursorY - TREE_BLOCK_GAP : 0;
    const layout: TreeLayout = { positions, dropZones, width: maxWidth, height: totalHeight };

    return {
      blocks,
      layout,
      parentOf,
      pillMetaById,
      expandedGroupStartMetaById,
      columns: blocks.flatMap((block) => block.columns),
    };
  }, [trees, collapsedSet, nodeHeights, groupNameById, expandedGroupSet, commandLookup]);

  // ── グループ表示モード: 名前付きグループの全出現箇所を、木を横断して集めて
  // 1出現=1本道として並べる（実データには手を入れない。詳細は groupOccurrences.ts 参照）。
  // 「今回限り」で統合したグループ（isTemporary）は、木の中での折りたたみピル表示自体は
  // 他のグループと同じようにできる必要があるため名前解決(groupNameById)には含めるが、
  // この一覧（グループタブ自体）には出さない（2026-11-05ユーザー要望）
  const temporaryGroupIds = useMemo(
    () => new Set((character?.namedComboGroups ?? []).filter((group) => group.isTemporary).map((group) => group.id)),
    [character],
  );
  const groupOccurrences = useMemo(
    () => findGroupOccurrences(trees, groupNameById).filter((occurrence) => !temporaryGroupIds.has(occurrence.groupId)),
    [trees, groupNameById, temporaryGroupIds],
  );

  const groupForest = useMemo(() => {
    let cursorY = 0;
    let maxWidth = 0;
    const blocks: GroupTreeBlock[] = [];
    const positions = new Map<string, NodePosition>();
    const dropZones: TaggedDropZone[] = [];
    const parentOf = new Map<string, string>();

    // 図鑑として使いたいので、同じgroupIdの出現は代表1件だけを描画する
    // （実データ・実際の出現数には一切手を付けない、表示上の間引きのみ。2026-08-30ユーザー指摘）
    const occurrencesByGroupId = new Map<string, GroupOccurrence[]>();
    groupOccurrences.forEach((occurrence) => {
      const list = occurrencesByGroupId.get(occurrence.groupId);
      if (list) {
        list.push(occurrence);
      } else {
        occurrencesByGroupId.set(occurrence.groupId, [occurrence]);
      }
    });

    // 同じ「用途」(NamedComboGroup.purpose)を持つグループは縦に積まず、1行に横並びで
    // まとめる（用途未設定のグループはこれまで通り1グループ=1行）。用途限定の小さな
    // グループが増えるほど画面が縦に肥大化する問題の解消策（2026-10-14ユーザー要望）
    const rows: { purpose?: string; representatives: GroupOccurrence[] }[] = [];
    const rowIndexByPurpose = new Map<string, number>();
    occurrencesByGroupId.forEach((occurrenceList) => {
      const [representative] = occurrenceList;
      const purpose = groupPurposeById.get(representative.groupId);

      if (purpose) {
        const existingRowIndex = rowIndexByPurpose.get(purpose);
        if (existingRowIndex !== undefined) {
          rows[existingRowIndex].representatives.push(representative);
          return;
        }
        rowIndexByPurpose.set(purpose, rows.length);
      }
      rows.push({ purpose, representatives: [representative] });
    });

    rows.forEach((row) => {
      let cursorX = 0;
      let rowHeight = 0;
      const offsetY = cursorY;

      row.representatives.forEach((representative, indexInRow) => {
        const viewRoot = representative.root;
        // TreeBlockと同じ形に収めるための表示専用の合成データ。実際のcomboTreesには存在しない
        const syntheticTree: ComboTree = {
          id: `group-occurrence-${representative.memberIds[0]}`,
          label: `${representative.groupName} ・ ${representative.treeLabel}`,
          root: viewRoot,
        };

        const nodeWidths: Record<string, number> = {};
        collectNodeWidths(viewRoot, nodeWidths, undefined, commandLookup);
        const layout = computeTreeLayout(viewRoot, collapsedSet, nodeHeights, TREE_LAYOUT_CONFIG, nodeWidths);

        const columns: TaggedColumn[] = [];
        const visit = (node: MoveNode, depth: number) => {
          if (node.children.length === 0) return;
          if (!isNodeExpanded(node, collapsedSet)) return;

          columns.push({ parentId: node.id, nodes: node.children, depth, treeId: syntheticTree.id });
          for (const child of node.children) {
            visit(child, depth + 1);
          }
        };
        visit(viewRoot, 0);

        const offsetX = cursorX;
        shiftPositions(layout.positions, offsetY, offsetX).forEach((pos, id) => positions.set(id, pos));
        layout.dropZones.forEach((dropZone) =>
          dropZones.push({ ...dropZone, x: dropZone.x + offsetX, y: dropZone.y + offsetY, treeId: syntheticTree.id }),
        );
        buildParentMap(viewRoot).forEach((parentId, id) => parentOf.set(id, parentId));

        blocks.push({
          tree: syntheticTree,
          viewRoot,
          offsetY,
          columns,
          groupId: representative.groupId,
          groupName: representative.groupName,
          treeLabel: representative.treeLabel,
          purpose: row.purpose,
          isFirstInRow: indexInRow === 0,
        });
        rowHeight = Math.max(rowHeight, layout.height);
        cursorX += layout.width + GROUP_ROW_GAP;
      });

      maxWidth = Math.max(maxWidth, cursorX - GROUP_ROW_GAP);
      cursorY += rowHeight + TREE_BLOCK_GAP;
    });

    const totalHeight = blocks.length > 0 ? cursorY - TREE_BLOCK_GAP : 0;
    const layout: TreeLayout = { positions, dropZones, width: maxWidth, height: totalHeight };

    return { blocks, layout, parentOf, columns: blocks.flatMap((block) => block.columns) };
  }, [groupOccurrences, groupPurposeById, collapsedSet, nodeHeights, commandLookup]);

  const activeForest = treeViewMode === 'group' ? groupForest : forest;

  // 誘導ガイド完了後、キャンバス最下部（③グループ化(始動B)のすぐ下）に「コンボの実例を
  // 見る」ボタンをインライン表示するための余白。以前はキャンバス外に浮かせたfixedボタン
  // だったが、サイドドロワー操作の邪魔になる・実際に操作した場所と離れているとの指摘を
  // 受けてこの位置に変更した（2026-08-31ユーザー指摘）。キャンバスの実サイズ（スクロール
  // 範囲）はforest.layout.heightから計算されるため、その分だけ底面を広げておかないと
  // ボタンがスクロールしても届かない領域に置かれてしまう
  const tutorialClosingCtaExtraHeight =
    character?.id === TUTORIAL_CHARACTER_ID && tutorialGuideStep === 'done' && treeViewMode === 'combo'
      ? 96
      : 0;

  const { exitingNodes, enteringNodes } = useTreeExpandAnimation(
    activeForest.layout,
    activeForest.parentOf,
    EXIT_TRANSITION_MS,
  );

  if (!character) {
    return (
      <div className="flex flex-col h-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
        <Header onLogoClick={goToCharacterSelect} />
        <main
          className="flex-1 flex items-center justify-center"
          style={{ color: 'var(--text-secondary)' }}
        >
          <p>キャラクターが見つかりませんでした。</p>
        </main>
      </div>
    );
  }

  // 置き攻めモード: 木の中身（キャンバス・サイドドロワーの編集フォーム）だけをコンボと
  // 入れ替える。ヘッダーの構成（ズームバー・サイドドロワー開閉ボタン等）やズーム/
  // ドロワー開閉の状態は、コンボ表示と同じものをそのまま使い回す（2026-10-09ユーザー
  // 指摘：ヘッダーの一部が別物になってしまっている。サイドドロワーなど基本的な画面は
  // そのままで、木の中身だけが変わる見た目にしたい）。グループ表示・コピー/グループ化
  // モード等コンボ専用の複雑な機能には触れないよう、JSX自体は早期returnで分けている
  if (libraryMode === 'okizeme') {
    return (
      <div className="flex flex-col h-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
        <Header
          onLogoClick={goToCharacterSelect}
          title={`${character.name} の置き攻め — ${character.okizemeTrees.length}本`}
          character={character}
          rightSlot={<LibraryModeTabs mode={libraryMode} onChange={setLibraryMode} />}
          secondRowRightSlot={
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <ViewModeTabs mode={treeViewMode} onChange={handleTreeViewModeChange} />
              <ComboDataListButton
                active={treeViewMode === 'list'}
                onClick={() => handleTreeViewModeChange('list')}
              />
              <CommandDisplayModeToggle active={commandDisplayMode} onToggle={toggleCommandDisplayMode} />
              <DrawerToggleButton isOpen={isDrawerOpen} onToggle={() => setIsDrawerOpen((open) => !open)} />
            </div>
          }
        />
        <OkizemeTreeView
          characterId={character.id}
          okizemeTrees={character.okizemeTrees}
          namedOkizemeGroups={character.namedOkizemeGroups}
          isReadOnly={isReadOnly}
          zoom={zoom}
          isDrawerOpen={isDrawerOpen}
        />
        <FloatingZoomBar zoom={zoom} onChange={setZoom} />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
      <Header
        onLogoClick={goToCharacterSelect}
        title={
          treeViewMode === 'combo'
            ? `${character.name} のコンボ`
            : treeViewMode === 'group'
              ? `${character.name} のグループ — ${groupOccurrences.length}箇所`
              : `${character.name} のコンボ評価一覧`
        }
        character={character}
        // 「コンボ/置き攻め」の切り替えは、コンボ/グループタブの「グループ」を選んだ時だけ
        // 1行目（パッチノート等と同じ高さ）に現れるようにする。最初から常に出しておく必要は
        // ない、というユーザー指摘（2026-10-09）を受けての配置
        rightSlot={
          treeViewMode === 'group' ? <LibraryModeTabs mode={libraryMode} onChange={setLibraryMode} /> : undefined
        }
        secondRowRightSlot={
          <div style={{ position: 'relative', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <ViewModeTabs mode={treeViewMode} onChange={handleTreeViewModeChange} />
            <ComboDataListButton
              active={treeViewMode === 'list'}
              onClick={() => handleTreeViewModeChange('list')}
            />
            <CommandDisplayModeToggle active={commandDisplayMode} onToggle={toggleCommandDisplayMode} />

            {/* グループタブ内でのみ表示。複数のグループを統合するための選択モードを
                切り替える（2026-11-05ユーザー要望） */}
            {treeViewMode === 'group' && !isReadOnly && (
              <button
                type="button"
                onClick={toggleGroupMergeSelectMode}
                className={isGroupMergeSelectMode ? 'btn-primary' : 'btn-ghost'}
                title="複数のグループを1つに統合して、新しいグループとして登録します"
                style={{
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  borderRadius: 9,
                  padding: '0 9px',
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {isGroupMergeSelectMode ? 'グループ選択中…' : 'グループを統合する'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen((open) => !open);
                if (tutorialGuideStep === 'openDrawer') setTutorialGuideStep('clickDamageNode');
              }}
              title={isDrawerOpen ? 'サイドドロワーを閉じる' : 'サイドドロワーを開く'}
              className={tutorialGuideStep === 'openDrawer' ? 'tutorial-guide-pulse' : undefined}
              style={{
                flexShrink: 0,
                width: 30,
                height: 28,
                borderRadius: 9,
                border: 'none',
                background: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {/* CSS(width/height/gapを持つ<span>3つ)だと極小サイズでの端末依存の
                  サブピクセル丸め次第で3本の太さがわずかに不揃いに見えることがあった
                  （2026-08-31ユーザー指摘）。SVGの座標指定に置き換えることで、拡大率や
                  端末のピクセル密度に関わらず常に同じ太さで描画されるようにした */}
              <svg width="16" height="12" viewBox="0 0 16 12" fill="none" aria-hidden="true">
                <rect x="0" y="0" width="16" height="2" rx="1" fill="#fff" />
                <rect x="0" y="5" width="16" height="2" rx="1" fill="#fff" />
                <rect x="0" y="10" width="16" height="2" rx="1" fill="#fff" />
              </svg>
            </button>

            {/* サイドドロワー開閉ボタンの誘導ガイド。チュートリアルキャラクターの初回のみ表示 */}
            {tutorialGuideStep === 'openDrawer' && (
              <div
                className="tutorial-guide-bubble"
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: 12,
                  width: 148,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--accent)',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 700,
                  lineHeight: 1.5,
                  textAlign: 'center',
                  boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)',
                  zIndex: 20,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: 10,
                    width: 0,
                    height: 0,
                    borderLeft: '6px solid transparent',
                    borderRight: '6px solid transparent',
                    borderBottom: '6px solid var(--accent)',
                  }}
                />
                ここをクリックすると
                <br />
                操作パネルが開きます
              </div>
            )}
          </div>
        }
      />

      <div className="flex-1 flex overflow-hidden">
        {/* ── ツリービュー本体 */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto"
          // 内側のキャンバス（木構造の実データ部分）だけでなく、コンボが1本も無い
          // 空の状態やコンボの右側・下側の余白でも同じようにドラッグでパンできる
          // ようにする（2026-09-30ユーザー要望：操作性向上のため、コンボが書かれて
          // いない箇所でもパンできるようにしたい）。handleCanvasMouseDown自体は
          // 「event.target === event.currentTarget（クリックした場所がそのdiv自身の
          // 背景で、ノード等の子要素の上ではない）」の時しか反応しないガードを持つ
          // ため、同じハンドラをここと内側のcanvas divの両方に付けても、ノード
          // クリックを奪ってしまうことはない（バブリング時、targetは変わらず
          // 内側divのままなので、外側のガードには一致せず二重発火しない）
          onMouseDown={handleCanvasMouseDown}
          style={{ position: 'relative', cursor: isPanning ? 'grabbing' : 'grab' }}
        >
          {treeViewMode === 'list' ? (
            <ComboRankingList
              characterId={character.id}
              trees={trees}
              moveList={character.moveList}
              onJumpTo={jumpToNodeInComboView}
            />
          ) : (treeViewMode === 'combo' ? trees.length === 0 : groupOccurrences.length === 0) ? (
            <div
              className="flex flex-col items-center justify-center gap-4 h-full"
              style={{ padding: '0 24px' }}
            >
              <div className="text-6xl">🌳</div>
              <p style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
                {treeViewMode === 'combo'
                  ? 'まだコンボの木がありません。右のパネルから始動技を入力して作成しましょう。'
                  : 'まだ名前付きグループがありません。木の中で一本道を選んで「グループ化」すると、ここに一覧できます。'}
              </p>
            </div>
          ) : (
            <div
              style={{
                position: 'relative',
                width: (activeForest.layout.width + CANVAS_PADDING * 2 + DRAWER_WIDTH) * zoom,
                height: (activeForest.layout.height + CANVAS_PADDING * 2 + tutorialClosingCtaExtraHeight) * zoom,
              }}
            >
              <div
                onMouseDown={handleCanvasMouseDown}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  // 右側だけ、サイドドロワーの幅ぶん常に余白を確保しておく。ドロワーが開くと
                  // キャンバス自体の表示幅がドロワーの分だけ物理的に狭まるため、この余白が
                  // 無いと右端付近のノードがドロワーの下に隠れたまま、スクロールしても
                  // 追い切れなくなる（2026-09-30ユーザー指摘）
                  width: activeForest.layout.width + CANVAS_PADDING * 2 + DRAWER_WIDTH,
                  height: activeForest.layout.height + CANVAS_PADDING * 2 + tutorialClosingCtaExtraHeight,
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top left',
                  cursor: isPanning ? 'grabbing' : 'grab',
                  userSelect: isPanning ? 'none' : undefined,
                }}
              >
                {treeViewMode === 'group' && (
                  <GroupOverviewContent
                    groupForest={groupForest}
                    zoom={zoom}
                    collapsedSet={collapsedSet}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={selectNode}
                    onToggleExpand={toggleNodeExpanded}
                    onStartCopyFrom={copyGroupFromGroupView}
                    onJumpTo={jumpToNodeInComboView}
                    onRenameGroup={(groupId, name) => renameComboGroup(character.id, groupId, name)}
                    onSetGroupPurpose={(groupId, purpose) => setComboGroupPurpose(character.id, groupId, purpose)}
                    existingGroupPurposes={existingGroupPurposes}
                    onStartGroupSync={startGroupSyncFromGroupView}
                    mergeSelectedIds={groupMergeSelectedSet}
                    onToggleMergeSelect={isGroupMergeSelectMode ? toggleGroupMergeSelection : undefined}
                    isGuest={isReadOnly}
                  />
                )}

                {treeViewMode === 'combo' && (
                <>
                <ConnectionsOverlay
                  columns={forest.columns}
                  zoom={zoom}
                  layout={forest.layout}
                  getLinkColor={getBranchLineColor}
                />

                {/* 木ごとのラベル・ルートノード */}
                {forest.blocks.map((block, blockIndex) => {
                  const rootPos = forest.layout.positions.get(block.viewRoot.id);
                  if (!rootPos) return null;

                  return (
                    <TreeBlockHeader
                      key={block.tree.id}
                      tree={block.tree}
                      x={rootPos.x}
                      offsetY={block.offsetY}
                      onDelete={
                        isReadOnly
                          ? undefined
                          : () => {
                              const ok = window.confirm(`「${block.tree.label}」を削除しますか？`);
                              if (ok) deleteComboTree(character.id, block.tree.id);
                            }
                      }
                      onMoveUp={
                        isReadOnly || blockIndex === 0
                          ? undefined
                          : () => moveComboTree(character.id, block.tree.id, 'up')
                      }
                      onMoveDown={
                        isReadOnly || blockIndex === forest.blocks.length - 1
                          ? undefined
                          : () => moveComboTree(character.id, block.tree.id, 'down')
                      }
                      onRename={
                        isReadOnly
                          ? undefined
                          : (label) => renameComboTree(character.id, block.tree.id, label)
                      }
                      onEditStarterMoves={
                        isReadOnly
                          ? undefined
                          : (options) =>
                              setComboTreeStarterMoveOptions(character.id, block.tree.id, options)
                      }
                      guideBadge={
                        tutorialGuideStep === 'expandGroup' && block.tree.id === tutorialGroupTree?.id
                          ? 'クリックで開ける！'
                          : undefined
                      }
                    />
                  );
                })}

                {forest.blocks.map((block) => {
                  const rootPos = forest.layout.positions.get(block.viewRoot.id);
                  if (!rootPos) return null;

                  const rootId = block.viewRoot.id;
                  const pillMeta = forest.pillMetaById.get(rootId);

                  return (
                    <div
                      key={block.tree.id}
                      style={{
                        position: 'absolute',
                        left: CANVAS_PADDING,
                        top: CANVAS_PADDING,
                        width: ROOT_WIDTH,
                        transform: `translate(${rootPos.x}px, ${rootPos.y}px)`,
                        transition: 'transform 220ms ease',
                      }}
                    >
                      {pillMeta ? (
                        <GroupPillNode
                          id={rootId}
                          groupName={pillMeta.groupName}
                          memberCount={pillMeta.memberIds.length}
                          onExpand={() => toggleGroupExpanded(rootId)}
                          onDragMouseDown={(event) =>
                            startNodeDrag(
                              character.id,
                              { kind: 'node', id: rootId, parentId: null },
                              event,
                              pillMeta.groupName,
                            )
                          }
                          readOnly={isReadOnly}
                          isDisabledByOtherMode={copyModeAnchorId !== null || groupModeActive}
                        />
                      ) : (
                        <MoveNodeCircle
                          node={block.viewRoot}
                          isRoot
                          isSelected={selectedNodeId === rootId}
                          onClick={() => handleNodeClick(rootId)}
                          isExpanded={isNodeExpanded(block.viewRoot, collapsedSet)}
                          onToggleExpand={
                            // 分岐（子が複数）していない開閉は見た目がほぼ変わらないため、
                            // 分岐しているノードだけ開閉ボタンを出す（2026-08-28ユーザー指定）
                            block.viewRoot.children.length > 1 ? () => toggleNodeExpanded(rootId) : undefined
                          }
                          readOnly={isReadOnly}
                          isCopyModeActive={copyModeAnchorId !== null}
                          isCopyAnchor={copyModeAnchorId === rootId}
                          isCopyCandidate={copyCandidateIds?.has(rootId) ?? false}
                          isCopySelected={copySelectedSet.has(rootId)}
                          isGroupModeActive={groupModeActive && groupModeAnchorId !== null}
                          isGroupAnchor={groupModeAnchorId === rootId}
                          isGroupCandidate={groupCandidateIds?.has(rootId) ?? false}
                          isGroupSelected={groupSelectedSet.has(rootId)}
                          groupBadge={
                            forest.expandedGroupStartMetaById.has(rootId)
                              ? {
                                  groupName: forest.expandedGroupStartMetaById.get(rootId)!.groupName,
                                  onCollapse: () => toggleGroupExpanded(rootId),
                                }
                              : undefined
                          }
                        />
                      )}
                    </div>
                  );
                })}

                {/* 各ノード */}
                {forest.columns.flatMap((column) =>
                  column.nodes.map((node) => {
                    const pos = forest.layout.positions.get(node.id);
                    if (!pos) return null;

                    const renderPos = enteringNodes.get(node.id) ?? pos;
                    const pillMeta = forest.pillMetaById.get(node.id);

                    return (
                      <div
                        key={node.id}
                        style={{
                          position: 'absolute',
                          left: CANVAS_PADDING,
                          top: CANVAS_PADDING,
                          width: NODE_WIDTH,
                          transform: `translate(${renderPos.x}px, ${renderPos.y}px)`,
                          transition: 'transform 220ms ease',
                        }}
                      >
                        {pillMeta ? (
                          <GroupPillNode
                            id={node.id}
                            groupName={pillMeta.groupName}
                            memberCount={pillMeta.memberIds.length}
                            onExpand={() => {
                              toggleGroupExpanded(node.id);
                              // ⑤誘導ガイド: 誘導対象のピルをクリックしたら次のステップへ進める
                              if (
                                tutorialGuideStep === 'expandGroup' &&
                                node.id === tutorialGroupTargetNodeId
                              ) {
                                setTutorialGuideStep('done');
                              }
                            }}
                            onDragMouseDown={(event) =>
                              startNodeDrag(
                                character.id,
                                { kind: 'node', id: node.id, parentId: column.parentId },
                                event,
                                pillMeta.groupName,
                              )
                            }
                            readOnly={isReadOnly}
                            isDisabledByOtherMode={copyModeAnchorId !== null || groupModeActive}
                            isGuideTarget={
                              tutorialGuideStep === 'expandGroup' &&
                              node.id === tutorialGroupTargetNodeId
                            }
                          />
                        ) : (
                          <MoveNodeCircle
                            node={node}
                            isSelected={selectedNodeId === node.id}
                            onClick={() => handleNodeClick(node.id)}
                            isExpanded={isNodeExpanded(node, collapsedSet)}
                            onToggleExpand={
                              node.children.length > 1 ? () => toggleNodeExpanded(node.id) : undefined
                            }
                            onDragMouseDown={(event) =>
                              startNodeDrag(
                                character.id,
                                { kind: 'node', id: node.id, parentId: column.parentId },
                                event,
                                resolveDisplayLabel(node),
                              )
                            }
                            readOnly={isReadOnly}
                            isCopyModeActive={copyModeAnchorId !== null}
                            isCopyAnchor={copyModeAnchorId === node.id}
                            isCopyCandidate={copyCandidateIds?.has(node.id) ?? false}
                            isCopySelected={copySelectedSet.has(node.id)}
                            isGroupModeActive={groupModeActive && groupModeAnchorId !== null}
                            isGroupAnchor={groupModeAnchorId === node.id}
                            isGroupCandidate={groupCandidateIds?.has(node.id) ?? false}
                            isGroupSelected={groupSelectedSet.has(node.id)}
                            groupBadge={
                              forest.expandedGroupStartMetaById.has(node.id)
                                ? {
                                    groupName: forest.expandedGroupStartMetaById.get(node.id)!.groupName,
                                    onCollapse: () => toggleGroupExpanded(node.id),
                                  }
                                : undefined
                            }
                            isGuideTarget={
                              tutorialGuideStep === 'clickDamageNode' &&
                              node.id === tutorialDamageTargetNodeId
                            }
                          />
                        )}
                      </div>
                    );
                  }),
                )}

                {/* 閉じて消えていくノード */}
                {Array.from(exitingNodes.entries())
                  .filter(([id]) => !forest.layout.positions.has(id))
                  .map(([id, pos]) => {
                    const node = findNodeInComboTrees(trees, id)?.node ?? null;
                    if (!node) return null;

                    return (
                      <div
                        key={id}
                        style={{
                          position: 'absolute',
                          left: CANVAS_PADDING,
                          top: CANVAS_PADDING,
                          width: NODE_WIDTH,
                          transform: `translate(${pos.x}px, ${pos.y}px)`,
                          transition: `transform ${EXIT_TRANSITION_MS}ms ease, opacity ${EXIT_TRANSITION_MS}ms ease`,
                          opacity: 0,
                          pointerEvents: 'none',
                        }}
                      >
                        <MoveNodeCircle
                          node={node}
                          isSelected={false}
                          onClick={() => {
                            // フェードアウト中は操作不可
                          }}
                        />
                      </div>
                    );
                  })}

                {/* ⑤誘導ガイド完了後のCTA。「③グループ化(始動B)」のすぐ下に置く
                    （2026-08-31ユーザー指摘: サイドドロワー操作の邪魔にならない・実際に
                    操作した場所の近くに出す） */}
                {character.id === TUTORIAL_CHARACTER_ID && tutorialGuideStep === 'done' && (
                  <div
                    style={{
                      position: 'absolute',
                      left: CANVAS_PADDING,
                      top: CANVAS_PADDING + forest.layout.height + 24,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        // サイドドロワーを開いたまま・グループを展開したまま実例へ移動すると
                        // 見えにくいため、遷移前に両方リセットする（2026-09-01ユーザー指摘）
                        setIsDrawerOpen(false);
                        collapseAllGroups();
                        selectCharacter(tutorialExampleCharacterId);
                      }}
                      className="tutorial-guide-bubble"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '16px 28px',
                        borderRadius: 999,
                        border: 'none',
                        background: 'var(--accent)',
                        color: '#fff',
                        fontSize: 15,
                        fontWeight: 800,
                        cursor: 'pointer',
                        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.4)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      コンボの実例を見る →
                    </button>
                  </div>
                )}
                </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── サイドドロワー（開閉可能。開閉ボタンはHeaderのtrailingSlot参照） */}
        <SideDrawerPanel
          characterId={character.id}
          comboTrees={trees}
          isOpen={isDrawerOpen}
          highlightComboInfoNodeId={
            tutorialGuideStep === 'openComboInfo' ? tutorialDamageTargetNodeId : null
          }
          onComboInfoOpened={() => setTutorialGuideStep('openFormula')}
          highlightFormulaNodeId={
            tutorialGuideStep === 'openFormula' ? tutorialDamageTargetNodeId : null
          }
          onFormulaOpened={() => setTutorialGuideStep('expandGroup')}
        />

        {/* ガイド開始前の導入。手順だけでなく「このツールが何をするものか」を先に一言説明する
            （2026-08-30ユーザー要望）。「はじめる」を押すと①ドロワーを開く誘導へ進む */}
        {character.id === TUTORIAL_CHARACTER_ID && tutorialGuideStep === 'intro' && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 50,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0, 0, 0, 0.55)',
            }}
          >
            <div
              style={{
                width: 'min(360px, 88vw)',
                padding: '24px 22px',
                borderRadius: 16,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                boxShadow: '0 20px 48px rgba(0, 0, 0, 0.5)',
                textAlign: 'center',
              }}
            >
              <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                Combo-LABへようこそ
              </p>
              <p
                style={{
                  margin: '10px 0 0',
                  fontSize: 12.5,
                  lineHeight: 1.7,
                  color: 'var(--text-secondary)',
                }}
              >
                分岐するコンボを木構造で整理し、ダメージやゲージを自動計算するツールです。
                少し触りながら使い方を見てみましょう。
              </p>
              <button
                type="button"
                onClick={() => setTutorialGuideStep('openDrawer')}
                style={{
                  marginTop: 16,
                  padding: '10px 20px',
                  borderRadius: 999,
                  border: 'none',
                  background: 'var(--accent)',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                はじめる →
              </button>
            </div>
          </div>
        )}

        {/* ⑤誘導ガイド完了後の締めの説明。実際に操作した場所（画面中央付近のグループ展開）に
            近い、画面中央のポップアップで一度だけ見せる。実例へのボタン自体はここには置かず、
            キャンバス側の「③グループ化(始動B)」のすぐ下に別途表示する（2026-08-31ユーザー指摘） */}
        {character.id === TUTORIAL_CHARACTER_ID &&
          tutorialGuideStep === 'done' &&
          !isClosingMessageDismissed && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 50,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(0, 0, 0, 0.55)',
              }}
            >
              <div
                style={{
                  width: 'min(400px, 88vw)',
                  padding: '28px 26px',
                  borderRadius: 16,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  boxShadow: '0 20px 48px rgba(0, 0, 0, 0.5)',
                  textAlign: 'center',
                }}
              >
                {closingMessagePage === 1 ? (
                  <>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                      コンボ情報を確認する操作はこれで一通りです
                    </p>
                    <p
                      style={{
                        margin: '10px 0 0',
                        fontSize: 12.5,
                        lineHeight: 1.7,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      実際のキャラクターのコンボでも、今と同じ操作でダメージやゲージなどの情報を確認できます。
                    </p>
                  </>
                ) : (
                  <>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                      このページでは自由にコンボを追加できます
                    </p>
                    <p
                      style={{
                        margin: '10px 0 0',
                        fontSize: 12.5,
                        lineHeight: 1.7,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      右のドロワーから技を選んで、好きなだけコンボを組んでみてください。
                      画面下の「コンボの実例を見る」から、実際のキャラクターのコンボも覗けます。
                    </p>
                  </>
                )}

                <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
                  {closingMessagePage === 1 ? (
                    <button
                      type="button"
                      onClick={() => setClosingMessagePage(2)}
                      title="次へ"
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        border: 'none',
                        background: 'var(--accent)',
                        color: '#fff',
                        fontSize: 16,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      ›
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsClosingMessageDismissed(true)}
                      style={{
                        padding: '10px 20px',
                        borderRadius: 999,
                        border: 'none',
                        background: 'var(--accent)',
                        color: '#fff',
                        fontSize: 13,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      閉じる
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
      </div>

      <NodeDragGhost />
      <FloatingZoomBar zoom={zoom} onChange={setZoom} />
      {treeViewMode === 'group' && !isReadOnly && isGroupMergeSelectMode && (
        <GroupMergeBar
          selectedCount={groupMergeSelectedIds.length}
          onConfirm={confirmGroupMergeFromGroupView}
          onCancel={toggleGroupMergeSelectMode}
        />
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 木ごとのラベル（始動技名・手数・削除ボタン）
// ────────────────────────────────────────────────────────────

function TreeBlockHeader({
  tree,
  x,
  offsetY,
  onDelete,
  onMoveUp,
  onMoveDown,
  onRename,
  onEditStarterMoves,
  guideBadge,
}: {
  tree: ComboTree;
  x: number;
  offsetY: number;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  // 未指定（ゲスト等）ならラベル変更アイコン自体を出さない
  onRename?: (label: string) => void;
  // 未指定、またはこの木が汎用コンボでなければ始動技一覧の編集アイコン自体を出さない
  onEditStarterMoves?: (starterMoveOptions: string[][]) => void;
  // 誘導ガイド（チュートリアル用）: 指定時、ラベルの横に短い一言バッジを添える。
  // ノードにぶら下げる吹き出し形式は木同士の縦間隔が狭いと重なる不具合があったため、
  // 位置が動かないこのヘッダー行に付ける方式に変更した（2026-08-31ユーザー指摘）
  guideBadge?: string;
}) {
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [draftLabel, setDraftLabel] = useState(tree.label);

  const startEditingLabel = () => {
    setDraftLabel(tree.label);
    setIsEditingLabel(true);
  };
  const commitEditingLabel = () => {
    setIsEditingLabel(false);
    if (draftLabel.trim() && draftLabel.trim() !== tree.label) {
      onRename?.(draftLabel.trim());
    }
  };

  const starterMoveOptions = tree.root.startingMoveOptions ?? [];
  const isGeneric = starterMoveOptions.length > 0;
  const [isEditingStarters, setIsEditingStarters] = useState(false);
  const [draftStartersText, setDraftStartersText] = useState(serializeStarterMoveOptions(starterMoveOptions));

  const startEditingStarters = () => {
    setDraftStartersText(serializeStarterMoveOptions(starterMoveOptions));
    setIsEditingStarters(true);
  };
  const commitEditingStarters = () => {
    setIsEditingStarters(false);
    onEditStarterMoves?.(parseStarterMoveOptionsText(draftStartersText));
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: CANVAS_PADDING + x,
        top: CANVAS_PADDING + offsetY - (isGeneric ? 34 + GENERIC_STARTER_LIST_ROW_HEIGHT : 34),
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
        {isEditingLabel ? (
          <input
            type="text"
            className="input-field"
            autoFocus
            value={draftLabel}
            onChange={(event) => setDraftLabel(event.target.value)}
            onBlur={commitEditingLabel}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitEditingLabel();
              if (event.key === 'Escape') setIsEditingLabel(false);
            }}
            style={{ fontSize: 14, fontWeight: 800, padding: '2px 6px', width: 160 }}
          />
        ) : (
          <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-primary)' }}>
            {tree.label}
          </span>
        )}

        {onRename && !isEditingLabel && (
          <button
            type="button"
            className="btn-icon"
            onClick={startEditingLabel}
            title="ラベルを変更"
            style={{ width: 22, height: 22 }}
          >
            <PencilIcon size={13} />
          </button>
        )}

        {isGeneric && onEditStarterMoves && (
          <button
            type="button"
            className="btn-icon"
            onClick={() => (isEditingStarters ? setIsEditingStarters(false) : startEditingStarters())}
            title="対象の始動技一覧を編集"
            style={{ width: 22, height: 22, fontSize: 13 }}
          >
            🔀
          </button>
        )}

        {(onMoveUp || onMoveDown) && (
          <div style={{ display: 'flex', gap: 2 }}>
            <ReorderButton direction="up" onClick={onMoveUp} title="この木を1つ上に移動" />
            <ReorderButton direction="down" onClick={onMoveDown} title="この木を1つ下に移動" />
          </div>
        )}

        {onDelete && (
          <button
            type="button"
            className="btn-icon"
            onClick={onDelete}
            title="この木を削除"
            style={{ width: 22, height: 22 }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}

        {guideBadge && (
          <span
            className="tutorial-guide-bubble"
            style={{
              padding: '3px 9px',
              borderRadius: 999,
              background: 'var(--accent)',
              color: '#fff',
              fontSize: 11,
              fontWeight: 800,
            }}
          >
            {guideBadge}
          </span>
        )}
      </div>

      {isGeneric && (
        <div
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: 'var(--text-secondary)',
            whiteSpace: 'nowrap',
          }}
        >
          対象の始動技: {starterMoveOptions.map((chain) => chain.join('→')).join('、')}
        </div>
      )}

      {isEditingStarters && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            marginTop: 6,
            zIndex: 30,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: 10,
            width: 220,
            display: 'grid',
            gap: 6,
            whiteSpace: 'normal',
          }}
        >
          <label style={{ display: 'grid', gap: 4, fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)' }}>
            対象の始動技（改行/カンマ区切り。2技以上を経由する候補は「→」で繋ぐ。ある段に
            複数パターンがある場合は「強P/4強P/2強P」のように「/」で並べると自動展開される。
            技名の後ろに「（C）」「（持続/C/PC/R/R持続）」で条件を添えると「その条件で当たった
            時だけ繋がる」を表現できる（持続=持続ヒット・通常補正、C=カウンター・ダメージ増、
            PC=パニッシュカウンター・ダメージ増とDゲージ削り、R/R持続=ラッシュ攻撃・通常補正。
            1つの括弧にまとめて書いても選択時は独立した候補に分かれる）
            <textarea
              className="input-field"
              autoFocus
              style={{ resize: 'vertical', fontFamily: 'inherit', width: '100%' }}
              rows={3}
              value={draftStartersText}
              onChange={(event) => setDraftStartersText(event.target.value)}
            />
          </label>
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button type="button" className="btn-ghost" onClick={() => setIsEditingStarters(false)}>
              キャンセル
            </button>
            <button type="button" className="btn-primary" onClick={commitEditingStarters}>
              保存
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ReorderButton({
  direction,
  onClick,
  title,
}: {
  direction: 'up' | 'down';
  onClick?: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      className="btn-icon"
      onClick={onClick}
      disabled={!onClick}
      title={title}
      style={{ width: 22, height: 22, opacity: onClick ? 1 : 0.3 }}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        {direction === 'up' ? <polyline points="18,15 12,9 6,15" /> : <polyline points="6,9 12,15 18,9" />}
      </svg>
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// コンボ木のノード表示（技名 ⇔ コマンド表記）切替ボタン。アプリ全体で1つの設定
// （store.commandDisplayMode）を切り替えるだけで、各ノード側（MoveNodeCircle）が
// 自分で技名からコマンドを解決する（2026-10-31ユーザー要望：専門用語の多い技名
// ではなく、矢印＋色付きボタンのコマンド表記だけでコンボを読めるようにしたい）。
// 一時的に「⋯」メニューへまとめていたが、チュートリアルほど使用頻度の低い機能では
// ないという指摘を受け、常時表示のボタンに戻した（整理は改めて行う。
// 2026-11-05ユーザー指摘）
// ────────────────────────────────────────────────────────────

function CommandDisplayModeToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={active ? 'btn-primary' : 'btn-ghost'}
      title="技名 / コマンド表記の切り替え（コマンド未登録の技は技名のまま表示されます）"
      style={{
        height: 28,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        borderRadius: 9,
        padding: '0 9px',
        fontSize: 11,
        fontWeight: 900,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      {active ? '🎮 コマンド表記' : '🔤 技名表記'}
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// ズームバーをキャンバスの右下に常時浮かせて表示する。ヘッダーのタブ/メニューとは
// 性質が違う「キャンバス自体の操作」のため、GoogleマップやFigmaのようにキャンバスの
// 手前に常時浮かぶ位置へ移した（2026-11-01ユーザー指摘：ヘッダーに置くのは中途半端で、
// 木より手前に常に見えている右下あたりの方が自然）。position:fixedなので、キャンバスを
// スクロール/パンしても画面上の位置は動かない
// ────────────────────────────────────────────────────────────

function FloatingZoomBar({
  zoom,
  onChange,
}: {
  zoom: number;
  onChange: (zoom: number) => void;
}) {
  return (
    <div style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 40, filter: 'drop-shadow(0 6px 16px rgba(0, 0, 0, 0.35))' }}>
      <ZoomBar zoom={zoom} onChange={onChange} />
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// グループ画面で複数のグループ（の出現箇所）を選んで統合するための確認バー。右下の
// ズームバーのすぐ上に常時浮かべて表示する（2026-11-05ユーザー要望：SA1/SA2/SA3のように
// 別々に作った複数のグループを、1つの折りたたみピルとして呼び出せるようにしたい）。
// 「これで統合」を押すまでは件数表示のみ、押した後は名前入力・再利用可否の確認に進む
// 2段階の流れにしている
// ────────────────────────────────────────────────────────────

function GroupMergeBar({
  selectedCount,
  onConfirm,
  onCancel,
}: {
  selectedCount: number;
  onConfirm: (name: string, isReusable: boolean) => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState<'select' | 'name'>('select');
  const [name, setName] = useState('');
  const [isReusable, setIsReusable] = useState(true);

  const handleConfirm = () => {
    if (!name.trim()) return;
    onConfirm(name, isReusable);
    setStep('select');
    setName('');
    setIsReusable(true);
  };

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 56,
        right: 16,
        zIndex: 40,
        display: 'grid',
        gap: 6,
        padding: '8px 10px',
        borderRadius: 12,
        background: 'rgba(15, 23, 42, 0.92)',
        border: '1px solid rgba(148, 163, 184, 0.3)',
        filter: 'drop-shadow(0 6px 16px rgba(0, 0, 0, 0.35))',
        minWidth: 200,
      }}
    >
      {step === 'select' ? (
        <>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#e5e7eb', whiteSpace: 'nowrap' }}>
            {selectedCount}件のグループを選択中
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn-primary"
              disabled={selectedCount < 2}
              onClick={() => setStep('name')}
              style={{ flex: 1, fontSize: 12, padding: '4px 10px', whiteSpace: 'nowrap' }}
              title={selectedCount < 2 ? 'あと1件以上選んでください' : '選んだグループを統合します'}
            >
              これで統合
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={onCancel}
              style={{ fontSize: 12, padding: '4px 10px', whiteSpace: 'nowrap' }}
            >
              キャンセル
            </button>
          </div>
        </>
      ) : (
        <>
          <input
            type="text"
            className="input-field"
            autoFocus
            placeholder="統合後の新しいグループ名"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleConfirm();
              if (event.key === 'Escape') setStep('select');
            }}
            style={{ fontSize: 12, padding: '4px 8px' }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#e5e7eb' }}>
            <input
              type="checkbox"
              checked={isReusable}
              onChange={(event) => setIsReusable(event.target.checked)}
            />
            今後も使うグループとして登録する（オフ＝今回限り。グループ一覧には出てきません）
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn-primary"
              disabled={!name.trim()}
              onClick={handleConfirm}
              style={{ flex: 1, fontSize: 12, padding: '4px 10px', whiteSpace: 'nowrap' }}
            >
              確定してコピー
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setStep('select')}
              style={{ fontSize: 12, padding: '4px 10px', whiteSpace: 'nowrap' }}
            >
              戻る
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// 画面比率（ズーム）バー
// ────────────────────────────────────────────────────────────

function ZoomBar({
  zoom,
  onChange,
}: {
  zoom: number;
  onChange: (zoom: number) => void;
}) {
  const clamp = (value: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));

  return (
    <div
      className="flex-shrink-0 flex items-center gap-2"
      style={{
        height: 32,
        padding: '0 10px',
        borderRadius: 11,
        background: 'rgba(15, 23, 42, 0.85)',
        border: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      <button
        type="button"
        onClick={() => onChange(clamp(zoom - ZOOM_STEP))}
        className="flex-shrink-0 flex items-center justify-center"
        style={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          background: 'transparent',
          color: '#e5e7eb',
          cursor: 'pointer',
          fontSize: 13,
          lineHeight: 1,
        }}
        title="縮小"
      >
        −
      </button>

      <input
        type="range"
        min={MIN_ZOOM}
        max={MAX_ZOOM}
        step={0.05}
        value={zoom}
        onChange={(event) => onChange(clamp(Number(event.target.value)))}
        style={{ width: 80, cursor: 'pointer' }}
      />

      <button
        type="button"
        onClick={() => onChange(clamp(zoom + ZOOM_STEP))}
        className="flex-shrink-0 flex items-center justify-center"
        style={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          border: '1px solid rgba(148, 163, 184, 0.3)',
          background: 'transparent',
          color: '#e5e7eb',
          cursor: 'pointer',
          fontSize: 13,
          lineHeight: 1,
        }}
        title="拡大"
      >
        ＋
      </button>

      <button
        type="button"
        onClick={() => onChange(1)}
        style={{
          minWidth: 34,
          textAlign: 'center',
          fontSize: 12,
          fontWeight: 700,
          color: '#94a3b8',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
        }}
        title="100%に戻す"
      >
        {Math.round(zoom * 100)}%
      </button>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// コンボ/グループ表示モード切り替えタブ
// ────────────────────────────────────────────────────────────

/** 「コンボ」か「置き攻め」かのデータセット切り替え。見た目はViewModeTabsと揃えている */
function LibraryModeTabs({
  mode,
  onChange,
}: {
  mode: 'combo' | 'okizeme';
  onChange: (mode: 'combo' | 'okizeme') => void;
}) {
  return (
    <div
      className="flex-shrink-0 flex items-center"
      style={{
        height: 32,
        padding: 3,
        gap: 2,
        borderRadius: 11,
        background: 'rgba(15, 23, 42, 0.85)',
        border: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      <ViewModeTabButton label="コンボ" active={mode === 'combo'} onClick={() => onChange('combo')} />
      <ViewModeTabButton label="置き攻め" active={mode === 'okizeme'} onClick={() => onChange('okizeme')} />
    </div>
  );
}

/**
 * サイドドロワー開閉ボタン。コンボ画面の同等ボタン（チュートリアル誘導と絡んでいる）から
 * 見た目だけを切り出した汎用版。置き攻めモードのヘッダーで使う
 * （2026-10-09ユーザー指摘：ヘッダーの一部が別物になってしまっている）
 */
function DrawerToggleButton({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={isOpen ? 'サイドドロワーを閉じる' : 'サイドドロワーを開く'}
      style={{
        flexShrink: 0,
        width: 30,
        height: 28,
        borderRadius: 9,
        border: 'none',
        background: 'var(--accent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
      }}
    >
      <svg width="16" height="12" viewBox="0 0 16 12" fill="none" aria-hidden="true">
        <rect x="0" y="0" width="16" height="2" rx="1" fill="#fff" />
        <rect x="0" y="5" width="16" height="2" rx="1" fill="#fff" />
        <rect x="0" y="10" width="16" height="2" rx="1" fill="#fff" />
      </svg>
    </button>
  );
}

function ViewModeTabs({
  mode,
  onChange,
}: {
  mode: 'combo' | 'group' | 'list';
  onChange: (mode: 'combo' | 'group' | 'list') => void;
}) {
  return (
    <div
      className="flex-shrink-0 flex items-center"
      style={{
        height: 32,
        padding: 3,
        gap: 2,
        borderRadius: 11,
        background: 'rgba(15, 23, 42, 0.85)',
        border: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      <ViewModeTabButton label="コンボ" active={mode === 'combo'} onClick={() => onChange('combo')} />
      <ViewModeTabButton label="グループ" active={mode === 'group'} onClick={() => onChange('group')} />
    </div>
  );
}

// 「一覧」（実体はダメージ・ゲージ等のコンボ評価データの集計表）は、木の表示モードとは
// 性質が違う別画面のため、上のコンボ/グループの2択タブからは外し、見ただけで中身が
// 分かる単独ボタンにした（2026-11-05ユーザー指摘：ホバー説明に頼らず、名称自体で
// 分かりやすくするべき。「ダメージ一覧」ではなくゲージ等も扱うため「コンボデータ一覧」とする）
function ComboDataListButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={active ? 'btn-primary' : 'btn-ghost'}
      style={{
        height: 28,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        borderRadius: 9,
        padding: '0 9px',
        fontSize: 11,
        fontWeight: 900,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      📊 コンボデータ一覧
    </button>
  );
}

function ViewModeTabButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        height: 26,
        padding: '0 12px',
        borderRadius: 8,
        border: 'none',
        background: active ? 'var(--accent)' : 'transparent',
        color: active ? '#fff' : '#94a3b8',
        fontSize: 12,
        fontWeight: 800,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );
}

// ────────────────────────────────────────────────────────────
// グループ表示モード: 名前付きグループの全出現箇所の一覧
// ────────────────────────────────────────────────────────────

// グループタブのブロックは、名前変更UIのためどのグループの出現かを追加で持つ
type GroupTreeBlock = TreeBlock & {
  groupId: string;
  groupName: string;
  treeLabel: string;
  // 同じ用途のグループをまとめた行の見出し表示に使う（2026-10-14ユーザー要望）
  purpose?: string;
  isFirstInRow: boolean;
};

type GroupForestLike = {
  blocks: GroupTreeBlock[];
  layout: TreeLayout;
  columns: TaggedColumn[];
};

function GroupOverviewContent({
  groupForest,
  zoom,
  collapsedSet,
  selectedNodeId,
  onSelectNode,
  onToggleExpand,
  onStartCopyFrom,
  onJumpTo,
  onRenameGroup,
  onSetGroupPurpose,
  existingGroupPurposes,
  onStartGroupSync,
  mergeSelectedIds,
  onToggleMergeSelect,
  isGuest,
}: {
  groupForest: GroupForestLike;
  zoom: number;
  collapsedSet: Set<string>;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onToggleExpand: (nodeId: string) => void;
  onStartCopyFrom: (nodeId: string) => void;
  onJumpTo: (nodeId: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onSetGroupPurpose: (groupId: string, purpose: string) => void;
  existingGroupPurposes: string[];
  onStartGroupSync: (nodeId: string) => void;
  mergeSelectedIds: Set<string>;
  // 未指定（統合の選択モード中でない時、またはゲスト等）ならチェックボックス自体を出さない
  onToggleMergeSelect?: (nodeId: string) => void;
  isGuest: boolean;
}) {
  return (
    <>
      <ConnectionsOverlay
        columns={groupForest.columns}
        zoom={zoom}
        layout={groupForest.layout}
        getLinkColor={getBranchLineColor}
      />

      {groupForest.blocks.map((block) => {
        const rootPos = groupForest.layout.positions.get(block.viewRoot.id);
        if (!rootPos) return null;

        const rootId = block.viewRoot.id;

        return (
          <div key={block.tree.id}>
            {/* 同じ用途のグループを横並びでまとめた行の見出し。行内の先頭ブロックにのみ
                1回だけ出す（2026-10-14ユーザー要望） */}
            {block.isFirstInRow && block.purpose && (
              <div
                style={{
                  position: 'absolute',
                  left: CANVAS_PADDING,
                  top: CANVAS_PADDING + block.offsetY - 54,
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--text-secondary)',
                }}
              >
                🏷️ {block.purpose}
              </div>
            )}

            <GroupOccurrenceHeader
              groupName={block.groupName}
              treeLabel={block.treeLabel}
              purpose={block.purpose}
              existingPurposes={existingGroupPurposes}
              x={rootPos.x}
              offsetY={block.offsetY}
              onStartCopy={() => onStartCopyFrom(rootId)}
              onJump={() => onJumpTo(rootId)}
              onRename={!isGuest ? (name) => onRenameGroup(block.groupId, name) : undefined}
              onSetPurpose={!isGuest ? (purpose) => onSetGroupPurpose(block.groupId, purpose) : undefined}
              onSync={!isGuest ? () => onStartGroupSync(rootId) : undefined}
              isSelectedForMerge={mergeSelectedIds.has(rootId)}
              onToggleMergeSelect={
                !isGuest && onToggleMergeSelect ? () => onToggleMergeSelect(rootId) : undefined
              }
            />

            <div
              style={{
                position: 'absolute',
                left: CANVAS_PADDING,
                top: CANVAS_PADDING,
                width: ROOT_WIDTH,
                transform: `translate(${rootPos.x}px, ${rootPos.y}px)`,
                transition: 'transform 220ms ease',
              }}
            >
              <MoveNodeCircle
                node={block.viewRoot}
                isRoot
                isSelected={selectedNodeId === rootId}
                onClick={() => onSelectNode(rootId)}
                isExpanded={isNodeExpanded(block.viewRoot, collapsedSet)}
                displayLabelOverride={block.groupName}
                onToggleExpand={
                  block.viewRoot.children.length > 1 ? () => onToggleExpand(rootId) : undefined
                }
                readOnly
              />
            </div>
          </div>
        );
      })}

      {groupForest.columns.flatMap((column) =>
        column.nodes.map((node) => {
          const pos = groupForest.layout.positions.get(node.id);
          if (!pos) return null;

          return (
            <div
              key={node.id}
              style={{
                position: 'absolute',
                left: CANVAS_PADDING,
                top: CANVAS_PADDING,
                width: NODE_WIDTH,
                transform: `translate(${pos.x}px, ${pos.y}px)`,
                transition: 'transform 220ms ease',
              }}
            >
              <MoveNodeCircle
                node={node}
                isSelected={selectedNodeId === node.id}
                onClick={() => onSelectNode(node.id)}
                isExpanded={isNodeExpanded(node, collapsedSet)}
                onToggleExpand={node.children.length > 1 ? () => onToggleExpand(node.id) : undefined}
                readOnly
              />
            </div>
          );
        }),
      )}
    </>
  );
}

function GroupOccurrenceHeader({
  groupName,
  treeLabel,
  purpose,
  existingPurposes,
  x,
  offsetY,
  onStartCopy,
  onJump,
  onRename,
  onSetPurpose,
  onSync,
  isSelectedForMerge,
  onToggleMergeSelect,
}: {
  groupName: string;
  treeLabel: string;
  // 未設定なら単独行、設定済みなら同じ値を持つグループと横並びの1行にまとまる
  purpose?: string;
  // 用途入力時のサジェスト候補（同じキャラの他グループがすでに使っている用途の一覧）
  existingPurposes: string[];
  x: number;
  offsetY: number;
  onStartCopy: () => void;
  onJump: () => void;
  // 未指定（ゲスト等）なら編集アイコン自体を出さない
  onRename?: (name: string) => void;
  // 未指定（ゲスト等）なら用途編集アイコン自体を出さない
  onSetPurpose?: (purpose: string) => void;
  // 未指定（ゲスト等）なら一括反映アイコン自体を出さない
  onSync?: () => void;
  isSelectedForMerge: boolean;
  // 未指定（ゲスト等）ならチェックボックス自体を出さない
  onToggleMergeSelect?: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(groupName);
  const [isEditingPurpose, setIsEditingPurpose] = useState(false);
  const [draftPurpose, setDraftPurpose] = useState(purpose ?? '');
  const purposeSuggestionsId = useId();

  const startEditing = () => {
    setDraftName(groupName);
    setIsEditing(true);
  };

  const commitEditing = () => {
    setIsEditing(false);
    if (draftName.trim() && draftName.trim() !== groupName) {
      onRename?.(draftName.trim());
    }
  };

  const startEditingPurpose = () => {
    setDraftPurpose(purpose ?? '');
    setIsEditingPurpose(true);
  };

  const commitEditingPurpose = () => {
    setIsEditingPurpose(false);
    if (draftPurpose.trim() !== (purpose ?? '')) {
      onSetPurpose?.(draftPurpose.trim());
    }
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: CANVAS_PADDING + x,
        top: CANVAS_PADDING + offsetY - 34,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        whiteSpace: 'nowrap',
      }}
      // グループ名自体はこのすぐ下のノードに表示されるようになったため、ここでは
      // アイコンだけを置く。どのツリーの出現箇所かはこのtitleでホバー確認できるようにする
      // （2026-10-14ユーザー要望：親ノードの表示をグループ名に差し替えたことに伴い、
      // 直前まであったここの文字ラベルは重複表示になるため廃止した）
      title={`${groupName}（${treeLabel}）`}
    >
      {isEditing && (
        <input
          type="text"
          className="input-field"
          autoFocus
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
          onBlur={commitEditing}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitEditing();
            if (event.key === 'Escape') setIsEditing(false);
          }}
          style={{ fontSize: 14, fontWeight: 800, padding: '2px 6px', width: 160 }}
        />
      )}

      {onRename && !isEditing && (
        <button
          type="button"
          className="btn-icon"
          onClick={startEditing}
          title="グループ名を変更"
          style={{ width: 20, height: 20 }}
        >
          <PencilIcon size={11} />
        </button>
      )}

      {isEditingPurpose && (
        <>
          <input
            type="text"
            list={purposeSuggestionsId}
            className="input-field"
            autoFocus
            placeholder="用途（空にすると解除）"
            value={draftPurpose}
            onChange={(event) => setDraftPurpose(event.target.value)}
            onBlur={commitEditingPurpose}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitEditingPurpose();
              if (event.key === 'Escape') setIsEditingPurpose(false);
            }}
            style={{ fontSize: 12, fontWeight: 700, padding: '2px 6px', width: 140 }}
          />
          <datalist id={purposeSuggestionsId}>
            {existingPurposes.map((candidate) => (
              <option key={candidate} value={candidate} />
            ))}
          </datalist>
        </>
      )}

      {onSetPurpose && !isEditingPurpose && (
        <button
          type="button"
          className="btn-icon"
          onClick={startEditingPurpose}
          title={
            purpose
              ? `用途を変更（現在: ${purpose}。同じ用途のグループは横並びの1ブロックにまとまります）`
              : '用途を設定（同じ用途を持つグループ同士は横並びの1ブロックにまとまります）'
          }
          style={{ width: 20, height: 20, fontSize: 11, opacity: purpose ? 1 : 0.5 }}
        >
          🏷️
        </button>
      )}

      {onSync && (
        <button
          type="button"
          className="btn-icon"
          onClick={onSync}
          title="このグループを編集して他の出現箇所へ一括反映（サイドドロワーが開きます）"
          style={{ width: 20, height: 20, fontSize: 11 }}
        >
          🔁
        </button>
      )}

      {onToggleMergeSelect && (
        <input
          type="checkbox"
          checked={isSelectedForMerge}
          onChange={onToggleMergeSelect}
          title="複数のグループを統合して、新しい1つのグループとして登録する時の選択に使います"
          style={{ width: 14, height: 14, cursor: 'pointer' }}
        />
      )}

      <button
        type="button"
        className="btn-icon"
        onClick={onStartCopy}
        title="このグループ全体をコピー"
        style={{ width: 20, height: 20, fontSize: 11 }}
      >
        📋
      </button>

      <button
        type="button"
        className="btn-icon"
        onClick={onJump}
        title="元のツリーへジャンプ（コンボ表示モードへ切り替わります）"
        style={{ width: 20, height: 20, fontSize: 11 }}
      >
        →
      </button>
    </div>
  );
}
