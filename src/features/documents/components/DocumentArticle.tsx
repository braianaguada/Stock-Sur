import { buildDocumentArticle } from "../print";
import "../document-presentation.css";

type Props = Parameters<typeof buildDocumentArticle>[0];

/** Renders the same escaped article used by print, not an entire embedded HTML document. */
export function DocumentArticle(props: Props) {
  return <div className="min-w-0 w-full" onErrorCapture={event => {
    if (event.target instanceof HTMLImageElement && event.target.hasAttribute("data-company-logo")) event.target.hidden = true;
  }}>

    <div dangerouslySetInnerHTML={{ __html: buildDocumentArticle(props) }} />
  </div>;
}
