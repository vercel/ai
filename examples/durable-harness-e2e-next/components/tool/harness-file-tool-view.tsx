import ToolSpinner from './tool-spinner';

type FileToolPart = {
  state: string;
  input?: {
    filePath?: string;
  };
};

export default function HarnessFileToolView({
  label,
  invocation,
}: {
  label: string;
  invocation: FileToolPart;
}) {
  const filePath = invocation.input?.filePath;
  if (!filePath) {
    return null;
  }

  const running =
    invocation.state === 'input-streaming' ||
    invocation.state === 'input-available';

  return (
    <div className="relative mb-2 text-sm text-gray-500">
      {running && <ToolSpinner />}
      <strong>{label}</strong>(<code>{filePath}</code>)
    </div>
  );
}
