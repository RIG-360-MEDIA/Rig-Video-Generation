"use client";

import { useState } from "react";
import {
  DndContext,
  useDraggable,
  useDroppable,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import type { ClipConfig } from "@/types";
import { CLIP_TYPES } from "@/lib/constants";

// ─── Props ────────────────────────────────────────────────────────────────────

export interface DraggableTimelineProps {
  paragraphs: Array<{ index: number; text: string; wordCount: number }>;
  clips: ClipConfig[];
  clipPositions: number[];
  onPositionsChange: (positions: number[]) => void;
}

// ─── Clip card (shared between draggable and overlay) ─────────────────────────

interface ClipCardProps {
  clip: ClipConfig;
  overlay?: boolean;
}

function ClipCard({ clip, overlay }: ClipCardProps) {
  const typeColor =
    clip.type === "broll" ? "#3b82f6" :
    clip.type === "sot"   ? "#22c55e" : "#d97706";
  const meta = CLIP_TYPES.find((c) => c.value === clip.type);

  return (
    <div
      style={{
        backgroundColor: overlay ? "var(--nf-surface-raised)" : "var(--nf-surface)",
        border: `1px solid var(--nf-border)`,
        borderLeft: `3px solid ${typeColor}`,
        borderRadius: "6px",
        padding: "7px 10px",
        boxShadow: overlay ? "0 4px 12px rgba(0,0,0,0.35)" : "none",
      }}
    >
      <div className="flex items-center gap-2">
        <span
          style={{
            backgroundColor: typeColor,
            color: "#fff",
            borderRadius: "3px",
            padding: "1px 5px",
            fontSize: "9px",
            fontWeight: 700,
            textTransform: "uppercase" as const,
            letterSpacing: "0.05em",
            flexShrink: 0,
          }}
        >
          {meta?.label ?? clip.type}
        </span>
        <span
          style={{
            fontSize: "11px",
            color: "var(--nf-text-secondary)",
            flex: 1,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap" as const,
          }}
        >
          {clip.label || `${meta?.label ?? clip.type} clip`}
        </span>
        <span
          style={{
            fontSize: "10px",
            color: "var(--nf-text-muted)",
            flexShrink: 0,
          }}
        >
          {clip.durationSeconds}s
        </span>
        <span
          style={{
            fontSize: "12px",
            color: "var(--nf-text-muted)",
            cursor: "grab",
            flexShrink: 0,
            userSelect: "none" as const,
          }}
        >
          ⠿
        </span>
      </div>
    </div>
  );
}

// ─── Draggable clip wrapper ───────────────────────────────────────────────────

function DraggableClipCard({ clip }: { clip: ClipConfig }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: clip.id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0 : 1,
        cursor: "grab",
      }}
      {...listeners}
      {...attributes}
    >
      <ClipCard clip={clip} />
    </div>
  );
}

// ─── Drop zone ────────────────────────────────────────────────────────────────

interface DropZoneProps {
  position: number;
  isDragActive: boolean;
  clipsHere: ClipConfig[];
}

function DropZone({ position, isDragActive, clipsHere }: DropZoneProps) {
  const { setNodeRef, isOver } = useDroppable({ id: `drop-${position}` });

  return (
    <div ref={setNodeRef} className="space-y-1.5 mt-1.5">
      {/* Draggable clips already at this position */}
      {clipsHere.map((clip) => (
        <DraggableClipCard key={clip.id} clip={clip} />
      ))}

      {/* Drop target — visible only while dragging */}
      {isDragActive && (
        <div
          style={{
            border: `2px dashed ${isOver ? "#6366f1" : "var(--nf-border)"}`,
            backgroundColor: isOver
              ? "rgba(99,102,241,0.08)"
              : "transparent",
            borderRadius: "6px",
            minHeight: "34px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "11px",
            color: isOver ? "#6366f1" : "var(--nf-text-muted)",
            transition: "all 0.12s ease",
          }}
        >
          {isOver ? "Drop here" : "drop zone"}
        </div>
      )}
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

export function DraggableTimeline({
  paragraphs,
  clips,
  clipPositions,
  onPositionsChange,
}: DraggableTimelineProps) {
  const [activeClipId, setActiveClipId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    })
  );

  const activeClip = clips.find((c) => c.id === activeClipId) ?? null;
  const isDragActive = activeClipId !== null;

  function handleDragStart(event: DragStartEvent) {
    setActiveClipId(event.active.id as string);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveClipId(null);
    const { active, over } = event;
    if (!over) return;

    const dropId = over.id as string;
    if (!dropId.startsWith("drop-")) return;

    const newPosition = parseInt(dropId.replace("drop-", ""), 10);
    if (isNaN(newPosition)) return;

    const clipIndex = clips.findIndex((c) => c.id === active.id);
    if (clipIndex === -1) return;

    const newPositions = [...clipPositions];
    newPositions[clipIndex] = newPosition;
    onPositionsChange(newPositions);
  }

  if (clips.length === 0 || paragraphs.length === 0) return null;

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div>
        {/* Instruction */}
        <p
          className="text-[11px] mb-3 italic"
          style={{ color: "var(--nf-text-muted)" }}
        >
          Drag clip cards to reorder them between script paragraphs.
        </p>

        <div className="space-y-2">
          {paragraphs.map((para) => {
            const clipsHere = clips.filter(
              (_, i) => clipPositions[i] === para.index
            );

            return (
              <div key={para.index}>
                {/* Paragraph card */}
                <div
                  style={{
                    backgroundColor: "var(--nf-surface-raised)",
                    border: "1px solid var(--nf-border)",
                    borderLeft: `3px solid ${para.index === 0 ? "#6366f1" : "#8b5cf6"}`,
                    borderRadius: "8px",
                    padding: "9px 12px",
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      style={{
                        fontSize: "9px",
                        fontWeight: 700,
                        textTransform: "uppercase" as const,
                        letterSpacing: "0.06em",
                        color: para.index === 0 ? "#6366f1" : "#8b5cf6",
                        marginTop: "3px",
                        flexShrink: 0,
                        minWidth: "72px",
                      }}
                    >
                      {para.index === 0 ? "On Camera" : `Narration ${para.index + 1}`}
                    </span>
                    <p
                      style={{
                        fontSize: "12px",
                        color: "var(--nf-text-secondary)",
                        lineHeight: "1.55",
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                      }}
                    >
                      {para.text}
                    </p>
                  </div>
                </div>

                {/* Drop zone beneath this paragraph */}
                <DropZone
                  position={para.index}
                  isDragActive={isDragActive}
                  clipsHere={clipsHere}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating drag overlay */}
      <DragOverlay>
        {activeClip && (
          <div style={{ cursor: "grabbing" }}>
            <ClipCard clip={activeClip} overlay />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
