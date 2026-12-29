'use client';
import { type ReactNode, useId, useState } from 'react';
import { cn } from '../lib/cn';

export interface Lane<Card> {
  id: string;
  title: string;
  cards: Card[];
}

/**
 * Work in stages. Dragging a card is a second way to press what its menu already offers: the same
 * command opens, and the server still decides (D-34). A stage that cannot take the card says why
 * while the card is over it. On a phone one stage shows at a time, and there is no dragging.
 */
export function Board<Card>({
  label,
  stagesLabel,
  lanes,
  cardKey,
  renderCard,
  empty,
  drag,
}: {
  label: string;
  /** Names the choice of stage on a phone. */
  stagesLabel: string;
  lanes: Lane<Card>[];
  cardKey: (card: Card) => string;
  renderCard: (card: Card) => ReactNode;
  /** In a stage with no cards. */
  empty: string;
  drag?: {
    /** Null when the stage takes the card. */
    blockedBecause: (card: Card, lane: string) => string | null;
    onDrop: (card: Card, lane: string) => void;
  };
}) {
  const [onPhone, setOnPhone] = useState(lanes[0]?.id);
  const [held, setHeld] = useState<Card | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const name = useId();
  const drop = () => {
    setHeld(null);
    setOver(null);
  };
  return (
    <>
      <fieldset className="-mx-4 flex min-w-0 gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none] md:hidden">
        <legend className="sr-only">{stagesLabel}</legend>
        {lanes.map((lane) => (
          <label
            key={lane.id}
            className="relative flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-muted has-checked:border-accent has-checked:bg-accent-tint has-checked:font-medium has-checked:text-accent-text has-focus-visible:outline-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={name}
              checked={lane.id === onPhone}
              onChange={() => setOnPhone(lane.id)}
              className="sr-only"
            />
            {lane.title}
            <span className="tabular text-caption">{lane.cards.length}</span>
          </label>
        ))}
      </fieldset>
      <div
        role="region"
        aria-label={label}
        // The keyboard has to reach the stages that are past the edge.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="flex gap-3 focus-visible:-outline-offset-2 md:h-[calc(100dvh-14.5rem)] md:min-h-96 md:overflow-x-auto md:pb-2"
      >
        {lanes.map((lane) => {
          const because = held && drag?.blockedBecause(held, lane.id);
          const from = held !== null && lane.cards.some((c) => cardKey(c) === cardKey(held));
          const here = over === lane.id && !from;
          return (
            // A drop target, and the menu of each card does the same for everyone else.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
            <section
              key={lane.id}
              aria-label={lane.title}
              onDragOver={(event) => {
                if (!held || from) return;
                setOver(lane.id);
                if (!because) event.preventDefault();
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setOver(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const card = held;
                drop();
                if (card && !because) drag?.onDrop(card, lane.id);
              }}
              className={cn(
                'relative flex min-h-0 flex-col rounded-panel bg-sunken outline-2 outline-transparent transition-[outline-color,opacity] md:w-66 md:max-w-80 md:shrink-0 md:grow',
                lane.id !== onPhone && 'max-md:hidden',
                'max-md:w-full max-md:bg-transparent',
                held && !from && because && 'opacity-60',
                here && because && 'opacity-100 outline-line-strong',
                here && !because && 'outline-accent',
              )}
            >
              <h2 className="flex items-center justify-between px-3.5 pt-3 pb-2 font-semibold max-md:sr-only">
                {lane.title}
                <span className="tabular text-caption font-normal text-muted">
                  {lane.cards.length}
                </span>
              </h2>
              {here && because && (
                <p className="mx-2 mb-2 animate-fade-in rounded-control bg-warning-tint px-3 py-2 text-caption text-warning">
                  {because}
                </p>
              )}
              {lane.cards.length === 0 ? (
                <p className="px-3.5 pt-1 pb-4 text-caption text-muted">{empty}</p>
              ) : (
                <ul className="relative flex min-h-0 flex-col gap-2 md:overflow-y-auto md:px-2 md:pb-2">
                  {lane.cards.map((card) => (
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- as above
                    <li
                      key={cardKey(card)}
                      draggable={drag !== undefined}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', cardKey(card));
                        setHeld(card);
                      }}
                      onDragEnd={drop}
                      className={cn(
                        held && cardKey(held) === cardKey(card) && 'opacity-50',
                        drag && 'md:cursor-grab',
                      )}
                    >
                      {renderCard(card)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
