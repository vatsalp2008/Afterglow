// A room's strokes as the studio's stroke store (ADR 0018). The Yjs document holds every
// finished stroke, keyed by id; this keeps them decoded into local units and time, in
// drawing order, and edits them for one person:
// - they change only strokes they drew: the eraser, Clear, snapping, and Refine skip others';
// - undo and redo take back only their own changes (a Y.UndoManager tracking their origin);
// - calls to replace with the same group (one erase gesture) merge into one undo step.
// Remote changes arrive through the same map and bump `version`, as local ones do.

import type { Stroke, StrokeStore } from '@afterglow/core';
import * as Y from 'yjs';
import { decodeStroke, encodeStroke, type StoredStroke } from './codec.ts';
import type { RoomSpace } from './space.ts';

/** The name of the strokes map in a room's document. */
export const STROKES = 'strokes';

const byTime = (a: Stroke, b: Stroke) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export class RoomStrokes implements StrokeStore {
  readonly me: string;
  private readonly map: Y.Map<StoredStroke>;
  private readonly undoManager: Y.UndoManager;
  /** Local changes are made in transactions with this origin, so the undo manager tracks only them. */
  private readonly origin = { room: 'local' };
  private space: RoomSpace;
  private decoded = new Map<string, { stroke: Stroke; author: string }>();
  private items: Stroke[] = [];
  private group: string | null = null;
  version = 0;

  constructor(doc: Y.Doc, me: string, space: RoomSpace) {
    this.me = me;
    this.space = space;
    this.map = doc.getMap<StoredStroke>(STROKES);
    // Each change is its own undo step unless `stopCapturing` isn't called (see `replace`).
    this.undoManager = new Y.UndoManager(this.map, {
      trackedOrigins: new Set([this.origin]),
      captureTimeout: Number.POSITIVE_INFINITY,
    });
    this.map.observe(this.onChange);
    this.decodeAll();
  }

  get strokes(): readonly Stroke[] {
    return this.items;
  }

  get canUndo(): boolean {
    return this.undoManager.canUndo();
  }

  get canRedo(): boolean {
    return this.undoManager.canRedo();
  }

  owns(stroke: Stroke): boolean {
    return this.decoded.get(stroke.id)?.author === this.me;
  }

  /** Whose a stroke is, or undefined if it isn't in the room. */
  authorOf(id: string): string | undefined {
    return this.decoded.get(id)?.author;
  }

  add(stroke: Stroke): void {
    this.edit(null, () => this.map.set(stroke.id, encodeStroke(stroke, this.me, this.space)));
  }

  clear(): void {
    const mine = this.items.filter((s) => this.owns(s));
    if (mine.length === 0) return;
    this.edit(null, () => {
      for (const s of mine) this.map.delete(s.id);
    });
  }

  /** Refused as a whole if it would remove someone else's stroke: its replacements would become this person's. */
  replace(removed: readonly Stroke[], added: readonly Stroke[], group: string | null = null): void {
    if (removed.length === 0 && added.length === 0) return;
    if (removed.some((s) => this.decoded.has(s.id) && !this.owns(s))) return;
    this.edit(group, () => {
      for (const s of removed) this.map.delete(s.id);
      for (const s of added) this.map.set(s.id, encodeStroke(s, this.me, this.space));
    });
  }

  undo(): boolean {
    this.group = null;
    this.undoManager.stopCapturing();
    return this.undoManager.undo() !== null;
  }

  redo(): boolean {
    this.group = null;
    this.undoManager.stopCapturing();
    return this.undoManager.redo() !== null;
  }

  /** A new local frame or clock: every stroke is decoded again. */
  setSpace(space: RoomSpace): void {
    this.space = space;
    this.decodeAll();
  }

  destroy(): void {
    this.map.unobserve(this.onChange);
    this.undoManager.destroy();
  }

  /** One local change, as one undo step unless it continues the last change's group. */
  private edit(group: string | null, change: () => void): void {
    if (group === null || group !== this.group) this.undoManager.stopCapturing();
    this.group = group;
    const doc = this.map.doc;
    if (doc) doc.transact(change, this.origin);
    else change();
  }

  private readonly onChange = (event: Y.YMapEvent<StoredStroke>): void => {
    // A map's keys are strings; Yjs types them as any.
    for (const key of event.keysChanged as Set<string>) {
      const value = this.map.get(key);
      const read = value === undefined ? null : decodeStroke(key, value, this.space);
      if (read) this.decoded.set(key, read);
      else this.decoded.delete(key);
    }
    this.rebuild();
  };

  private decodeAll(): void {
    this.decoded.clear();
    this.map.forEach((value, key) => {
      const read = decodeStroke(key, value, this.space);
      if (read) this.decoded.set(key, read);
    });
    this.rebuild();
  }

  private rebuild(): void {
    this.items = [...this.decoded.values()].map((d) => d.stroke).sort(byTime);
    this.version += 1;
  }
}
