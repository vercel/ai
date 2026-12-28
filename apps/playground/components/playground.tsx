'use client';

import { Chat } from '@ai-sdk/react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { FileUIPart } from 'ai';
import type { ChatMessage } from '@/lib/chat';
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGES,
  MAX_REQUEST_BYTES,
  toImagePart,
} from '@/lib/images';
import { formatModelPath } from '@/lib/model-path';
import {
  getDefaultModelIds,
  getNewColumnModelId,
  MAX_COLUMNS,
  type ModelOption,
} from '@/lib/models';
import { AttachmentPreviews } from './attachments';
import { ModelColumn } from './model-column';
import { PromptInput } from './prompt-input';
import { SignInButton } from './sign-in-button';

/** A column has its own conversation, which it sends to /api/chat. */
interface Column {
  id: string;
  modelId: string;
  chat: Chat<ChatMessage>;
}

function createColumn(modelId: string): Column {
  const id = crypto.randomUUID();
  return { id, modelId, chat: new Chat<ChatMessage>({ id }) };
}

export function Playground({
  models: initialModels,
  initialModelIds,
  hasModelsInUrl,
  teamName,
  topUpUrl,
}: {
  models: ModelOption[];
  initialModelIds: string[];
  /** Whether the initial models come from the URL instead of defaults. */
  hasModelsInUrl: boolean;
  teamName: string;
  topUpUrl: string;
}) {
  const [models, setModels] = useState(initialModels);
  const [input, setInput] = useState('');
  const [columns, setColumns] = useState(() =>
    initialModelIds.map(createColumn),
  );
  const [busyColumnIds, setBusyColumnIds] = useState<string[]>([]);
  const [balance, setBalance] = useState<number>();
  const [attachments, setAttachments] = useState<FileUIPart[]>([]);
  const [promptError, setPromptError] = useState<string>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isBusy = busyColumnIds.length > 0;

  const updateColumn = (id: string, update: Partial<Column>) =>
    setColumns(current =>
      current.map(column =>
        column.id === id ? { ...column, ...update } : column,
      ),
    );

  // The page renders without eligibility when the access token had expired.
  // /api/models refreshes the token and returns the models with eligibility.
  const hasEligibility = models.some(model => model.eligibility);
  const hasChosenModel = useRef(hasModelsInUrl);

  useEffect(() => {
    if (hasEligibility) return;

    let isCurrent = true;

    fetch('/api/models')
      .then(response => (response.ok ? response.json() : undefined))
      .then((loaded: ModelOption[] | undefined) => {
        if (!isCurrent || !loaded?.some(model => model.eligibility)) return;
        setModels(loaded);

        // Replace defaults that the team cannot use, unless the user already
        // chose a model.
        if (!hasChosenModel.current) {
          const modelIds = getDefaultModelIds(loaded);
          setColumns(current =>
            current.map((column, index) => ({
              ...column,
              modelId: modelIds[index] ?? column.modelId,
            })),
          );
        }
      })
      .catch(() => {});

    return () => {
      isCurrent = false;
    };
  }, [hasEligibility]);

  // Keeps the models in the URL, so that the comparison can be shared and
  // survives a reload. The defaults stay out of it.
  const modelPath = formatModelPath(columns.map(column => column.modelId));

  useEffect(() => {
    if (!hasChosenModel.current) return;

    if (window.location.pathname !== modelPath) {
      window.history.replaceState(
        null,
        '',
        `${modelPath}${window.location.search}`,
      );
    }
  }, [modelPath]);

  // Shows the credits of the team that pays, updated after every response.
  useEffect(() => {
    if (isBusy) return;

    let isCurrent = true;

    fetch('/api/credits')
      .then(response => (response.ok ? response.json() : undefined))
      .then((credits: { balance?: string } | undefined) => {
        const value = Number(credits?.balance);
        if (isCurrent) setBalance(Number.isFinite(value) ? value : undefined);
      })
      .catch(() => {});

    return () => {
      isCurrent = false;
    };
  }, [isBusy]);

  const acceptsImages = (modelId: string) =>
    models.find(model => model.id === modelId)?.acceptsImages ?? false;
  const canAttach = columns.some(column => acceptsImages(column.modelId));
  const modelsWithoutImages = columns
    .map(column => column.modelId)
    .filter(modelId => !acceptsImages(modelId));

  const attach = async (files: File[]) => {
    setPromptError(undefined);
    if (!canAttach) return;

    const images = files.filter(file =>
      ACCEPTED_IMAGE_TYPES.includes(file.type),
    );
    if (images.length < files.length) {
      setPromptError('Only PNG, JPEG, WebP, and GIF images can be attached.');
    }

    const room = MAX_IMAGES - attachments.length;
    if (images.length > room) {
      setPromptError(`A prompt can have up to ${MAX_IMAGES} images.`);
    }

    try {
      const parts = await Promise.all(images.slice(0, room).map(toImagePart));
      setAttachments(current => [...current, ...parts].slice(0, MAX_IMAGES));
    } catch {
      setPromptError('Could not read the image.');
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const text = input.trim();
    if (!text || isBusy) return;

    // Models that do not accept images get the prompt without them.
    const requests = columns.map(column => ({
      column,
      files: acceptsImages(column.modelId) ? attachments : [],
    }));

    // Each request has the whole conversation, with its images.
    const isTooLarge = requests.some(
      ({ column, files }) =>
        JSON.stringify([...column.chat.messages, files, text]).length >
        MAX_REQUEST_BYTES,
    );
    if (isTooLarge) {
      setPromptError(
        'The conversation has too many images to send. Reload the page to start over, or send fewer images.',
      );
      return;
    }

    setInput('');
    setAttachments([]);
    setPromptError(undefined);

    // The same prompt goes to every model. Each request names its model.
    for (const { column, files } of requests) {
      column.chat.sendMessage(
        { text, files },
        { body: { model: column.modelId } },
      );
    }
  };

  const stop = () => {
    for (const { chat } of columns) chat.stop();
  };

  const addColumn = () => {
    hasChosenModel.current = true;
    setColumns(current => [
      ...current,
      createColumn(
        getNewColumnModelId(
          models,
          current.map(column => column.modelId),
        ),
      ),
    ]);
  };

  const removeColumn = (removed: Column) => {
    hasChosenModel.current = true;
    removed.chat.stop();
    setColumns(current => current.filter(column => column !== removed));
    setBusyColumnIds(current => current.filter(id => id !== removed.id));
  };

  const setColumnBusy = (id: string, isColumnBusy: boolean) =>
    setBusyColumnIds(current => {
      const others = current.filter(other => other !== id);
      return isColumnBusy ? [...others, id] : others;
    });

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      // Images can be dropped anywhere on the playground.
      onDragOver={event => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDrop={event => {
        if (event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        attach([...event.dataTransfer.files]);
      }}
    >
      <div className="flex items-center gap-4 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm text-neutral-600">
        <div className="mr-auto">
          {balance != null && balance >= 0
            ? `$${balance.toFixed(2)} in AI Gateway credits for team`
            : 'Team'}{' '}
          <span className="font-medium text-neutral-900">{teamName}</span>{' '}
          <span className="whitespace-nowrap">
            (
            <SignInButton
              chooseTeam
              className="underline hover:text-neutral-900"
            >
              Switch Team
            </SignInButton>
            )
          </span>
        </div>
        <button
          type="button"
          onClick={addColumn}
          disabled={columns.length >= MAX_COLUMNS}
          className="shrink-0 underline disabled:no-underline disabled:opacity-40"
        >
          Add model
        </button>
      </div>

      <div className="flex min-h-0 flex-1 snap-x snap-mandatory divide-x divide-neutral-200 overflow-x-auto sm:snap-none">
        {columns.map(column => (
          <ModelColumn
            key={column.id}
            chat={column.chat}
            models={models}
            modelId={column.modelId}
            onModelIdChange={modelId => {
              hasChosenModel.current = true;
              updateColumn(column.id, { modelId });
            }}
            onBusyChange={isColumnBusy =>
              setColumnBusy(column.id, isColumnBusy)
            }
            onRemove={
              columns.length > 1 ? () => removeColumn(column) : undefined
            }
            teamName={teamName}
            topUpUrl={topUpUrl}
          />
        ))}
      </div>

      <form
        onSubmit={submit}
        className="space-y-2 border-t border-neutral-200 p-3"
      >
        <AttachmentPreviews
          attachments={attachments}
          onRemove={removed =>
            setAttachments(current =>
              current.filter(attachment => attachment !== removed),
            )
          }
        />
        {attachments.length > 0 && modelsWithoutImages.length > 0 && (
          <p className="text-xs text-neutral-500">
            Images are not sent to {modelsWithoutImages.join(', ')}, which
            cannot read them.
          </p>
        )}
        {promptError && (
          <p role="alert" className="text-xs text-red-700">
            {promptError}
          </p>
        )}
        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(',')}
            multiple
            hidden
            onChange={event => {
              attach([...(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={!canAttach || attachments.length >= MAX_IMAGES}
            title={
              canAttach
                ? 'Attach images, or paste or drop them'
                : 'None of the models accepts images'
            }
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent"
          >
            Image
          </button>
          <PromptInput
            value={input}
            onValueChange={setInput}
            onPasteFiles={attach}
            placeholder={
              columns.length === 1
                ? 'Send a prompt…'
                : `Send a prompt to ${columns.length === 2 ? 'both' : `all ${columns.length}`} models…`
            }
          />
          {isBusy ? (
            <button
              type="button"
              onClick={stop}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              Send
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
