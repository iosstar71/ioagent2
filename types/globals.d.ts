// 검사용 선언 (실행되는 코드 없음). 화면 코드의 전역 이름은 소스에서 바로 읽음 — 여기에는 브라우저 쪽 이름과 검사기가 알 수 없는 것만

// 화면 요소는 id 로 찾으므로 어떤 요소인지 검사기가 알 수 없음 — 입력칸 · 표 · 캔버스의 칸을 모든 요소에서 쓸 수 있게 (없는 이름을 쓴 것은 그대로 잡힘)
interface Node {
  classList: DOMTokenList; dataset: DOMStringMap; style: CSSStyleDeclaration; innerHTML: string; tagName: string; id: string;
  readonly localName: string; readonly namespaceURI: string | null; closest: any; matches: any; querySelector: any; querySelectorAll: any; getAttribute: any; setAttributeNS: any; remove(): void;
}
interface Element {
  value: any; checked: boolean; disabled: boolean; hidden: any; type: string; name: string; files: any; options: any; selectedOptions: any; selectedIndex: number; selected: boolean;
  selectionStart: number; selectionEnd: number; select(): void; setSelectionRange: any; readOnly: boolean; placeholder: string; title: string; open: boolean; multiple: boolean; accept: string;
  defaultValue: any; min: string; max: string; htmlFor: string; label: any; text: string; form: any; showPicker?: any; tBodies: any; tHead: any; rows: any; cells: any; cellIndex: number; rowIndex: number;
  colSpan: number; rowSpan: number; getContext: any; width: any; height: any; href: string; download: string; src: string; content: any; innerText: string; isContentEditable: boolean; contentEditable: any;
  offsetParent: any; offsetTop: number; offsetLeft: number; offsetWidth: number; offsetHeight: number; tabIndex: number; draggable: boolean; onclick: any; onload: any; onerror: any;
  focus(options?: any): void; blur(): void; click(): void;
  _checks?: any; _onOk?: any;                // 묻는 창 (app-base)
  _cands?: any; _lazyBound?: boolean;        // 주간보고 후보 목록 (펼칠 때 그림)
  _userEdited?: boolean;                     // 사람이 고친 입력칸 (프로젝트 만들기)
}
interface EventTarget {
  value: any; checked: boolean; files: any; result: any; error: any; tagName: string; id: string; name: string; type: string; disabled: boolean; readOnly: boolean; dataset: any; classList: any; style: any;
  closest: any; matches: any; contains: any; parentElement: any; isContentEditable: boolean; getAttribute: any; hasAttribute: any;
}
interface Event {
  key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; clientX: number; clientY: number; button: number; buttons: number; isComposing: boolean;
  relatedTarget: any; dataTransfer: any; clipboardData: any;
}
interface Window {
  clipboardData?: any; msCrypto?: any; showDirectoryPicker?: any;                       // 브라우저마다 있거나 없는 것
  INLINE_MANUAL_HTML?: string; REPORT_VIEWER_GZ?: string; __IOSTAR_TABLET__?: boolean;  // 배포할 때 도구가 넣는 값
}
// window 에 붙이거나(지운 화면의 빈 함수 · 배포할 때 넣는 자료) Node 시험에서도 읽는 파일이라, 검사기가 전역 이름으로 보지 못하는 것
declare var HomeScreenManager: any, ColResize: any, PwdHash: any, SampleTimeline: any, ZipPack: any, ExecRisk: any, CompatGuard: any, AX_INITIAL_DATA: any, IOSTAR_REPORT: any;
declare function renderDashboard(): void;
interface Navigator { msSaveOrOpenBlob?: any; }

// 한 객체를 여러 파일로 나눈 곳(Object.assign(X, { … })) — 나눈 부분의 this = 합친 객체
interface ObjectConstructor { assign<T extends object, U>(target: T, source: U & ThisType<T & U>): T & U; }
