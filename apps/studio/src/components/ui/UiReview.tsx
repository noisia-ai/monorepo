import type {ReactNode} from "react";

/** Keep the decision reachable while reading. The phone starts with the
 * decision, then the document, then related work. */
export function UiReview({summary,children,related}: {summary:ReactNode;children:ReactNode;related:ReactNode}) {
  return <div className="ui-review">
    <aside className="ui-review-side">
      {summary}
      <div className="ui-review-more">{related}</div>
    </aside>
    <div className="ui-review-body">{children}</div>
  </div>;
}

export function UiProgress({filled,total,label}:{filled:number;total:number;label:string}){
  return <label className="ui-progress">{label}
    <progress value={filled} max={Math.max(total,1)} aria-label={label}/>
  </label>;
}
