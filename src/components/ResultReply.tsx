import { responseParts } from '../data/responseDetails';
import { FileBase, Markdown } from './Markdown';

export function ResultReply({ text, files, detailsOnly = false }: { text: string; files?: FileBase; detailsOnly?: boolean }) {
  const { answer, details } = responseParts(text);
  return (
    <>
      {!detailsOnly && answer && <Markdown text={answer} files={files} />}
      {details.length > 0 && (
        <section className="det-block response-details" aria-label="Additional information">
          <h3 className="sub-h">Additional information</h3>
          {details.map((detail, i) => (
            <div key={i} data-kind={detail.kind}>
              <h4 className="sub-h">{detail.title}</h4>
              <pre>{detail.content}</pre>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
