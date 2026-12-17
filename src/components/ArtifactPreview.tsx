import { useEffect, useRef, useState } from 'react';
import { Button } from './Controls';
import { DrawioPreview } from './DrawioPreview';
import { Loading, Notice } from './Notice';

export type ArtifactLoader = (path: string, signal: AbortSignal) => Promise<Blob>;

const types = new Map([
  ['.drawio', 'application/xml'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'], ['.webp', 'image/webp'], ['.avif', 'image/avif'],
  ['.wav', 'audio/wav'], ['.mp3', 'audio/mpeg'], ['.m4a', 'audio/mp4'],
  ['.ogg', 'audio/ogg'], ['.webm', 'video/webm'], ['.mp4', 'video/mp4'],
]);

export function artifactType(path: string): string | undefined {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? types.get(path.slice(dot).toLowerCase()) : undefined;
}

export function ArtifactPreview({ path, load }: { path: string; load: ArtifactLoader }) {
  const [shown, setShown] = useState(false);
  const mime = artifactType(path);
  if (!mime) return null;
  return (
    <div className="artifact-preview">
      <Button kind="quiet" small onClick={() => setShown(!shown)} aria-expanded={shown}>
        {shown ? 'Hide preview' : mime === 'application/xml' ? 'View diagram' : 'Preview media'}
      </Button>
      {shown && <ArtifactContent key={path} path={path} mime={mime} load={load} />}
    </div>
  );
}

function ArtifactContent({ path, mime, load }: { path: string; mime: string; load: ArtifactLoader }) {
  const [result, setResult] = useState<{ file: Blob; url?: string } | { error: string }>();
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    const request = new AbortController();
    let url: string | undefined;
    loader.current(path, request.signal).then((file) => {
      if (request.signal.aborted) return;
      if (mime !== 'application/xml') url = URL.createObjectURL(file.slice(0, file.size, mime));
      setResult({ file, url });
    }).catch((error: unknown) => {
      if (!request.signal.aborted) setResult({ error: error instanceof Error ? error.message : 'The preview could not be loaded.' });
    });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, mime]);

  if (!result) return <Loading />;
  if ('error' in result) return <Notice kind="error">{result.error}</Notice>;
  if (mime === 'application/xml') return <DrawioPreview file={result.file} />;
  const decodeFailed = () => setResult({ error: 'This browser could not preview this file.' });
  if (mime.startsWith('image/')) return <img src={result.url} onError={decodeFailed} alt={path} />;
  if (mime.startsWith('audio/')) return <audio controls src={result.url} onError={decodeFailed} aria-label={path} />;
  return <video controls playsInline src={result.url} onError={decodeFailed} aria-label={path} />;
}
