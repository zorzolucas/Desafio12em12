import { useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Rec } from '../../lib/queries.ts';
import { CoverArt } from '../game.tsx';
import { Button, cx } from '../ui.tsx';

// Carregado sob demanda: o dnd-kit só entra quando o dono reordena.
function SortableCover({ rec }: { rec: Rec }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: rec.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-roledescription="capa arrastável"
      aria-label={rec.game.title}
      className={cx(
        'cursor-grab touch-none overflow-hidden rounded-md border border-line active:cursor-grabbing',
        isDragging && 'relative z-10 border-sunset-from shadow-xl shadow-black/50',
      )}
    >
      <CoverArt title={rec.game.title} url={rec.cover?.url} />
      <p className="truncate bg-surface px-2 py-1.5 text-xs">{rec.game.title}</p>
    </div>
  );
}

export function ReorderBoard({
  recommendations,
  saving,
  onSave,
  onCancel,
}: {
  recommendations: Rec[];
  saving: boolean;
  onSave: (ids: string[]) => void;
  onCancel: () => void;
}) {
  const [items, setItems] = useState(recommendations);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setItems((current) => {
      const from = current.findIndex((r) => r.id === active.id);
      const to = current.findIndex((r) => r.id === over.id);
      return arrayMove(current, from, to);
    });
  };

  return (
    <section aria-label="Reordenar jogos" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">
          Arraste as capas para mudar a ordem. No teclado: Espaço para pegar, setas para mover, Espaço para soltar.
        </p>
        <div className="flex gap-2">
          <Button onClick={onCancel}>Cancelar</Button>
          <Button variant="primary" busy={saving} onClick={() => onSave(items.map((r) => r.id))}>
            Salvar ordem
          </Button>
        </div>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((r) => r.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 sm:gap-4">
            {items.map((rec) => (
              <SortableCover key={rec.id} rec={rec} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  );
}
