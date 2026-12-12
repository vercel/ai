'use client';

import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { isIneligible, type ModelOption } from '@/lib/models';
import { CreditsBadge } from './model-info';

/**
 * Selects a model from a list that the user can filter by typing. Each word
 * of the query must appear in the model ID or name. Models that the team
 * needs AI Gateway credits for stay selectable, marked with a badge.
 */
export function ModelPicker({
  models,
  modelId,
  onModelIdChange,
}: {
  models: ModelOption[];
  modelId: string;
  onModelIdChange: (modelId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const options = models.filter(model => {
    const text = `${model.id} ${model.name}`.toLowerCase();
    return words.every(word => text.includes(word));
  });

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const open = () => {
    const selected = models.findIndex(model => model.id === modelId);
    setActiveIndex(Math.max(selected, 0));
    setQuery('');
    setIsOpen(true);
  };

  const choose = (option: ModelOption | undefined) => {
    if (option) onModelIdChange(option.id);
    setIsOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (!isOpen) return open();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex(index =>
          Math.min(Math.max(index + step, 0), options.length - 1),
        );
        break;
      }
      case 'Enter':
        if (isOpen) {
          event.preventDefault();
          choose(options[activeIndex]);
        }
        break;
      case 'Escape':
        if (isOpen) {
          event.preventDefault();
          setIsOpen(false);
        }
        break;
    }
  };

  const isSelectedIneligible = isIneligible(
    models.find(model => model.id === modelId),
  );

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-label="Model"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          isOpen && options[activeIndex]
            ? `${listId}-${activeIndex}`
            : undefined
        }
        // While the list is open, the input holds the filter and the selected
        // model moves to the placeholder.
        value={isOpen ? query : modelId}
        placeholder={modelId}
        spellCheck={false}
        autoComplete="off"
        onFocus={open}
        onClick={() => {
          if (!isOpen) open();
        }}
        onBlur={() => setIsOpen(false)}
        onChange={event => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setIsOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={`w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm ${
          isSelectedIneligible ? 'pr-20' : ''
        }`}
      />
      {isSelectedIneligible && !isOpen && (
        <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
          <CreditsBadge />
        </span>
      )}
      {isOpen && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Models"
          className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 text-sm shadow-lg"
        >
          {options.length === 0 && (
            <li className="px-2 py-1.5 text-neutral-500">No matching model</li>
          )}
          {options.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.id === modelId}
              data-index={index}
              // Keep the focus in the input, so that blur does not close the
              // list before the click selects the model.
              onMouseDown={event => event.preventDefault()}
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => choose(option)}
              className={`flex cursor-pointer items-center gap-2 px-2 py-1.5 ${
                index === activeIndex ? 'bg-neutral-100' : ''
              } ${option.id === modelId ? 'font-medium' : ''}`}
            >
              <span className="min-w-0 flex-1 truncate">
                {option.id}
                {option.name !== option.id && (
                  <>
                    {' '}
                    <span className="ml-1 text-neutral-500">{option.name}</span>
                  </>
                )}
              </span>
              {isIneligible(option) && <CreditsBadge />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
