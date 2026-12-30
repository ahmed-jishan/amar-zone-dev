"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { motion, AnimatePresence, useDragControls, useMotionValue } from "framer-motion";
import {
  X,
  Minus,
  Maximize2,
  Calculator,
  History,
  Trash2,
  Pin,
  PinOff,
  Copy,
  Check,
  RotateCcw,
  Search,
  FunctionSquare,
  Trash,
  GripHorizontal,
  Delete,
  Binary,
} from "lucide-react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { evaluateExpression, parseBaseValue, formatBaseValue, isValidDigitForBase, MAX_EXPRESSION_LENGTH, type BinaryBase } from "@/features/money/calculator";

// ─── Utility ─────────────────────────────────────────────────────────────────
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const generateId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const formatNumber = (num: number): string => {
  if (!Number.isFinite(num)) return "Invalid";
  if (Math.abs(num) > 1e12 || (Math.abs(num) < 1e-6 && num !== 0)) {
    return num.toExponential(6);
  }
  return parseFloat(num.toPrecision(12)).toLocaleString("en-US", {
    maximumFractionDigits: 8,
  });
};

// ─── Types ───────────────────────────────────────────────────────────────────
interface HistoryItem {
  id: string;
  expression: string;
  result: string;
  timestamp: number;
  pinned: boolean;
}

interface CalculatorPosition {
  x: number;
  y: number;
}

interface CalculatorStore {
  isOpen: boolean;
  isMinimized: boolean;
  isScientific: boolean;
  isBinary: boolean;
  position: CalculatorPosition;
  history: HistoryItem[];
  memory: number;
  open: () => void;
  close: () => void;
  toggle: () => void;
  minimize: () => void;
  maximize: () => void;
  toggleScientific: () => void;
  toggleBinary: () => void;
  setPosition: (pos: CalculatorPosition) => void;
  addHistory: (item: Omit<HistoryItem, "id" | "timestamp">) => void;
  removeHistory: (id: string) => void;
  clearHistory: () => void;
  togglePin: (id: string) => void;
  setMemory: (val: number) => void;
  memoryClear: () => void;
}

// ─── Zustand Store ───────────────────────────────────────────────────────────
const useCalculatorStore = create<CalculatorStore>()(
  persist(
    (set, get) => ({
      isOpen: false,
      isMinimized: false,
      isScientific: false,
      isBinary: false,
      position: { x: 0, y: 0 },
      history: [],
      memory: 0,
      open: () => set({ isOpen: true, isMinimized: false }),
      close: () => set({ isOpen: false }),
      toggle: () => set((s) => ({ isOpen: !s.isOpen, isMinimized: false })),
      minimize: () => set({ isMinimized: true }),
      maximize: () => set({ isMinimized: false }),
      toggleScientific: () =>
        set((s) => ({ isScientific: !s.isScientific, isBinary: false })),
      toggleBinary: () => set((s) => ({ isBinary: !s.isBinary, isScientific: false })),
      setPosition: (pos) => set({ position: pos }),
      addHistory: (item) =>
        set((s) => ({
          history: [
            {
              ...item,
              id: generateId(),
              timestamp: Date.now(),
              pinned: false,
            },
            ...s.history,
          ].slice(0, 200),
        })),
      removeHistory: (id) =>
        set((s) => ({ history: s.history.filter((h) => h.id !== id) })),
      clearHistory: () => set({ history: [] }),
      togglePin: (id) =>
        set((s) => ({
          history: s.history.map((h) =>
            h.id === id ? { ...h, pinned: !h.pinned } : h
          ),
        })),
      setMemory: (val) => set({ memory: val }),
      memoryClear: () => set({ memory: 0 }),
    }),
    {
      name: "selfsync-calculator-v2",
      partialize: (state) => ({
        position: state.position,
        history: state.history,
        memory: state.memory,
        isScientific: state.isScientific,
        isBinary: state.isBinary,
      }),
    }
  )
);

// ─── Button Config ───────────────────────────────────────────────────────────
interface CalcButton {
  label: string;
  value: string;
  type: "number" | "operator" | "function" | "action" | "scientific";
  icon?: React.ReactNode;
  span?: number;
  scientific?: boolean;
}

const BASIC_BUTTONS: CalcButton[][] = [
  [
    { label: "C", value: "clear", type: "action" },
    { label: "⌫", value: "backspace", type: "action" },
    { label: "%", value: "%", type: "operator" },
    { label: "÷", value: "/", type: "operator" },
  ],
  [
    { label: "7", value: "7", type: "number" },
    { label: "8", value: "8", type: "number" },
    { label: "9", value: "9", type: "number" },
    { label: "×", value: "*", type: "operator" },
  ],
  [
    { label: "4", value: "4", type: "number" },
    { label: "5", value: "5", type: "number" },
    { label: "6", value: "6", type: "number" },
    { label: "−", value: "-", type: "operator" },
  ],
  [
    { label: "1", value: "1", type: "number" },
    { label: "2", value: "2", type: "number" },
    { label: "3", value: "3", type: "number" },
    { label: "+", value: "+", type: "operator" },
  ],
  [
    { label: "0", value: "0", type: "number", span: 2 },
    { label: ".", value: ".", type: "number" },
    { label: "=", value: "equals", type: "action" },
  ],
];

const SCIENTIFIC_BUTTONS: CalcButton[][] = [
  [
    { label: "sin", value: "sin(", type: "scientific" },
    { label: "cos", value: "cos(", type: "scientific" },
    { label: "tan", value: "tan(", type: "scientific" },
    { label: "π", value: "π", type: "scientific" },
  ],
  [
    { label: "log", value: "log(", type: "scientific" },
    { label: "ln", value: "ln(", type: "scientific" },
    { label: "√", value: "√(", type: "scientific" },
    { label: "x²", value: "^2", type: "scientific" },
  ],
  [
    { label: "xʸ", value: "^", type: "scientific" },
    { label: "e", value: "e", type: "scientific" },
    { label: "|x|", value: "abs(", type: "scientific" },
    { label: "n!", value: "fact(", type: "scientific" },
  ],
];


const MEMORY_BUTTONS: CalcButton[] = [
  { label: "MC", value: "mc", type: "action" },
  { label: "MR", value: "mr", type: "action" },
  { label: "M+", value: "m+", type: "action" },
  { label: "M−", value: "m-", type: "action" },
];

const HEX_BUTTONS: CalcButton[] = [
  { label: "A", value: "A", type: "number" },
  { label: "B", value: "B", type: "number" },
  { label: "C", value: "C", type: "number" },
  { label: "D", value: "D", type: "number" },
  { label: "E", value: "E", type: "number" },
  { label: "F", value: "F", type: "number" },
];

const BINARY_BASES: BinaryBase[] = ["BIN", "DEC", "OCT", "HEX"];

// ─── Performance-optimized Button Component ─────────────────────────────────
// Uses CSS transition instead of JS animation for 120Hz-like speed
function CalcButton({
  children,
  onClick,
  className,
  active,
  disabled = false,
  label,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  active?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const [isPressed, setIsPressed] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();

  const handlePointerDown = () => {
    if (disabled) return;
    setIsPressed(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  };

  const handlePointerUp = () => {
    if (disabled) return;
    setIsPressed(false);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    onClick?.();
    if (e.detail > 0) e.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
  };

  return (
    <button
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      disabled={disabled}
      aria-pressed={active}
      aria-label={label}
      className={cn(
        "relative overflow-hidden select-none",
        "transition-transform duration-[80ms] ease-out",
        isPressed ? "scale-[0.93]" : "scale-100",
        disabled && "opacity-40 cursor-not-allowed",
        className
      )}
      style={{ touchAction: "manipulation" }}
    >
      {children}
    </button>
  );
}

// ─── History Panel ───────────────────────────────────────────────────────────
function HistoryPanel({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { history, removeHistory, clearHistory, togglePin } = useCalculatorStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const filteredHistory = useMemo(() => {
    let items = history;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      items = items.filter(
        (h) =>
          h.expression.toLowerCase().includes(q) ||
          h.result.toLowerCase().includes(q)
      );
    }
    return [...items].sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return b.timestamp - a.timestamp;
    });
  }, [history, searchQuery]);

  const groupedHistory = useMemo(() => {
    const groups: { [key: string]: HistoryItem[] } = {};
    const now = new Date();
    const today = now.toDateString();
    const yesterday = new Date(now.setDate(now.getDate() - 1)).toDateString();

    filteredHistory.forEach((item) => {
      const date = new Date(item.timestamp).toDateString();
      let label = date;
      if (date === today) label = "Today";
      else if (date === yesterday) label = "Yesterday";
      else label = new Date(item.timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

      if (!groups[label]) groups[label] = [];
      groups[label].push(item);
    });
    return groups;
  }, [filteredHistory]);

  const handleCopy = async (result: string, id: string) => {
    try {
      await navigator.clipboard.writeText(result);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = result;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 bg-black/20 backdrop-blur-sm z-[9998]"
            onClick={onClose}
          />
          <motion.div
            initial={{ x: "100%", opacity: 0.8 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "100%", opacity: 0.8 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            className="fixed right-0 top-0 bottom-0 w-full max-w-md z-[9999]"
          >
            <div className="h-full bg-slate-950/95 backdrop-blur-2xl border-l border-white/10 shadow-2xl flex flex-col">
              {/* Header */}
              <div className="p-5 border-b border-white/5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={onClose}
                      className="p-2 rounded-lg hover:bg-white/10 text-white/70 transition-colors"
                      title="Close history"
                      aria-label="Close history"
                    >
                      <X className="w-5 h-5" />
                    </motion.button>
                    <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center">
                      <History className="w-5 h-5 text-indigo-400" />
                    </div>
                    <div>
                      <h3 className="text-white font-semibold text-lg">History</h3>
                      <p className="text-white/40 text-xs">{history.length} calculations</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {history.length > 0 && (
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={clearHistory}
                        className="p-2 rounded-lg hover:bg-red-500/10 text-red-400 transition-colors"
                        title="Clear all history"
                      >
                        <Trash2 className="w-4 h-4" />
                      </motion.button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                  <input
                    type="text"
                    placeholder="Search calculations..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-indigo-500/50 focus:bg-white/10 transition-all"
                  />
                </div>
              </div>

              <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-6">
                {Object.keys(groupedHistory).length === 0 ? (
                  <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col items-center justify-center h-64 text-white/30"
                  >
                    <History className="w-12 h-12 mb-3 opacity-50" />
                    <p className="text-sm">No calculations yet</p>
                    <p className="text-xs mt-1">Your history will appear here</p>
                  </motion.div>
                ) : (
                  Object.entries(groupedHistory).map(([date, items]) => (
                    <div key={date}>
                      <h4 className="text-xs font-medium text-white/40 uppercase tracking-wider mb-3 px-1">
                        {date}
                      </h4>
                      <div className="space-y-2">
                        <AnimatePresence mode="popLayout">
                          {items.map((item) => (
                            <motion.div
                              key={item.id}
                              layout
                              initial={{ opacity: 0, scale: 0.95 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.95, x: 50 }}
                              transition={{ duration: 0.15 }}
                              className="group relative bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 hover:border-white/10 rounded-xl p-3.5 transition-all cursor-pointer"
                            >
                              <div className="flex items-start justify-between">
                                <div className="flex-1 min-w-0">
                                  <p className="text-white/50 text-sm font-mono truncate">
                                    {item.expression}
                                  </p>
                                  <p className="text-white text-lg font-semibold mt-1 font-mono">
                                    {item.result}
                                  </p>
                                  <p className="text-white/20 text-xs mt-1">
                                    {new Date(item.timestamp).toLocaleTimeString("en-US", {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity ml-2">
                                  <motion.button
                                    whileTap={{ scale: 0.9 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      togglePin(item.id);
                                    }}
                                    className={cn(
                                      "p-1.5 rounded-lg transition-colors",
                                      item.pinned
                                        ? "bg-amber-500/20 text-amber-400"
                                        : "hover:bg-white/10 text-white/40"
                                    )}
                                  >
                                    {item.pinned ? (
                                      <Pin className="w-3.5 h-3.5" />
                                    ) : (
                                      <PinOff className="w-3.5 h-3.5" />
                                    )}
                                  </motion.button>
                                  <motion.button
                                    whileTap={{ scale: 0.9 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleCopy(item.result, item.id);
                                    }}
                                    className="p-1.5 rounded-lg hover:bg-white/10 text-white/40 transition-colors"
                                  >
                                    {copiedId === item.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </motion.button>
                                  <motion.button
                                    whileTap={{ scale: 0.9 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeHistory(item.id);
                                    }}
                                    className="p-1.5 rounded-lg hover:bg-red-500/10 text-white/40 hover:text-red-400 transition-colors"
                                  >
                                    <Trash className="w-3.5 h-3.5" />
                                  </motion.button>
                                </div>
                              </div>
                              {item.pinned && (
                                <div className="absolute left-0 top-3 bottom-3 w-0.5 bg-amber-500/60 rounded-r-full" />
                              )}
                            </motion.div>
                          ))}
                        </AnimatePresence>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

// ─── Main Calculator Component ───────────────────────────────────────────────
export default function CalculatorModal() {
  const isOpen = useCalculatorStore((s) => s.isOpen);
  const isMinimized = useCalculatorStore((s) => s.isMinimized);
  const isScientific = useCalculatorStore((s) => s.isScientific);
  const isBinary = useCalculatorStore((s) => s.isBinary);
  const position = useCalculatorStore((s) => s.position);
  const memory = useCalculatorStore((s) => s.memory);
  const open = useCalculatorStore((s) => s.open);
  const close = useCalculatorStore((s) => s.close);
  useEffect(() => () => { if (useCalculatorStore.getState().isOpen) close(); }, [close]);
  const addHistory = useCalculatorStore((s) => s.addHistory);
  const setPosition = useCalculatorStore((s) => s.setPosition);
  const minimize = useCalculatorStore((s) => s.minimize);
  const maximize = useCalculatorStore((s) => s.maximize);
  const toggleScientific = useCalculatorStore((s) => s.toggleScientific);
  const toggleBinary = useCalculatorStore((s) => s.toggleBinary);
  const memoryClear = useCalculatorStore((s) => s.memoryClear);
  const setMemory = useCalculatorStore((s) => s.setMemory);

  const [display, setDisplay] = useState("0");
  const [expression, setExpression] = useState("");
  const [preview, setPreview] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [degMode, setDegMode] = useState(false);
  const [inverse, setInverse] = useState(false);
  const [copied, setCopied] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [binaryDisplay, setBinaryDisplay] = useState("0");
  const [binaryExpression, setBinaryExpression] = useState("");
  const [binaryError, setBinaryError] = useState<string | null>(null);
  const [binaryBase, setBinaryBase] = useState<BinaryBase>("BIN");
  const [binaryUndoStack, setBinaryUndoStack] = useState<string[]>([]);
  const [binaryRedoStack, setBinaryRedoStack] = useState<string[]>([]);
  const [modalScale, setModalScale] = useState(1);
  const [dragBounds, setDragBounds] = useState({ left: 0, top: 0, right: 0, bottom: 0 });
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const layoutRafRef = useRef<number>(0);

  const activeDisplay = isBinary ? binaryDisplay : display;
  const activeExpression = isBinary ? binaryExpression : expression;
  const activeError = isBinary ? binaryError : error;

  const binaryConversions = useMemo(() => {
    const parsed = parseBaseValue(binaryExpression || "0", binaryBase);
    if (parsed === null) {
      return { BIN: "--", DEC: "--", OCT: "--", HEX: "--" };
    }
    return {
      BIN: formatBaseValue(parsed, "BIN"),
      DEC: formatBaseValue(parsed, "DEC"),
      OCT: formatBaseValue(parsed, "OCT"),
      HEX: formatBaseValue(parsed, "HEX"),
    };
  }, [binaryExpression, binaryBase]);

  const displayRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();

  useEffect(() => {
    if (isOpen && !isMinimized && !historyOpen) containerRef.current?.focus({ preventScroll: true });
  }, [isOpen, isMinimized, historyOpen]);

  // Motion values for smooth dragging
  const x = useMotionValue(position.x || 0);
  const y = useMotionValue(position.y || 0);

  useEffect(() => {
    x.set(position.x || 0);
    y.set(position.y || 0);
  }, [position.x, position.y, x, y]);

  useEffect(() => {
    if (!isOpen || position.x !== 0 || position.y !== 0) return;
    const width = 360;
    const height = 520;
    const centeredX = Math.max(16, (window.innerWidth - width) / 2);
    const centeredY = Math.max(16, (window.innerHeight - height) / 2);
    setPosition({ x: centeredX, y: centeredY });
  }, [isOpen, position.x, position.y, setPosition]);

  // Combined layout effect: one shot per frame only (eliminates redundant re-layouts)
  useEffect(() => {
    if (!isOpen) return;

    const updateLayout = () => {
      if (!contentRef.current || !containerRef.current) return;

      // Scale - only compute when necessary
      const width = 360;
      const sHeight = contentRef.current.scrollHeight || 520;
      const viewportWidth = window.visualViewport?.width || window.innerWidth;
      const viewportHeight = window.visualViewport?.height || window.innerHeight;
      const bottomNav = document.querySelector('.bottom-nav') as HTMLElement | null;
      const bottomOffset = bottomNav?.getBoundingClientRect().height || 0;
      const availableWidth = Math.max(0, viewportWidth - 24);
      const availableHeight = Math.max(0, viewportHeight - 24 - bottomOffset);
      const scaleX = availableWidth / width;
      const scaleY = availableHeight / sHeight;
      const nextScale = Math.min(1, scaleX, scaleY);
      const finiteScale = Number.isFinite(nextScale) ? nextScale : 1;
      setModalScale(finiteScale);

      // Bounds - only if scale changed significantly
      const rect = containerRef.current.getBoundingClientRect();
      const sWidth = width * finiteScale;
      const sHeightScaled = sHeight * finiteScale;
      const overflowX = sWidth * 0.2;
      const overflowY = sHeightScaled * 0.2;
      setDragBounds({
        left: -overflowX,
        top: -overflowY,
        right: Math.max(-overflowX, viewportWidth - sWidth + overflowX),
        bottom: Math.max(-overflowY, viewportHeight - bottomOffset - sHeightScaled + overflowY),
      });
    };

    // Throttled RAF - only one per frame max
    const rafUpdate = () => {
      if (layoutRafRef.current) cancelAnimationFrame(layoutRafRef.current);
      layoutRafRef.current = requestAnimationFrame(updateLayout);
    };

    rafUpdate();
    window.addEventListener("resize", rafUpdate);
    window.visualViewport?.addEventListener("resize", rafUpdate);

    return () => {
      if (layoutRafRef.current) cancelAnimationFrame(layoutRafRef.current);
      window.removeEventListener("resize", rafUpdate);
      window.visualViewport?.removeEventListener("resize", rafUpdate);
    };
  }, [isOpen, isScientific, isBinary]);

  // Auto-scroll display (optimized)
  useEffect(() => {
    if (displayRef.current) {
      displayRef.current.scrollLeft = displayRef.current.scrollWidth;
    }
  }, [display, expression]);

  // Preview calculation (debounced to avoid lag while typing)
  const previewTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);

    if (expression && !error && !isBinary) {
      previewTimeoutRef.current = setTimeout(() => {
        const { result, error: err } = evaluateExpression(expression, degMode);
        setPreview(result !== null && !err ? formatNumber(result) : "");
      }, 80); // 80ms debounce for preview
    } else {
      setPreview("");
    }

    return () => {
      if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
    };
  }, [expression, error, isBinary, degMode]);

  // Save position on drag end
  const handleDragEnd = useCallback(() => {
    const width = containerRef.current?.offsetWidth || 360;
    const height = containerRef.current?.offsetHeight || 520;
    const newX = x.get();
    const newY = y.get();
    const clampedX = Math.max(0, Math.min(window.innerWidth - width, newX));
    const clampedY = Math.max(0, Math.min(window.innerHeight - height, newY));
    setPosition({ x: clampedX, y: clampedY });
  }, [setPosition, x, y]);

  const pushUndo = () => {
    setUndoStack((prev) => [...prev.slice(-20), expression]);
    setRedoStack([]);
  };

  const pushBinaryUndo = () => {
    setBinaryUndoStack((prev) => [...prev.slice(-20), binaryExpression]);
    setBinaryRedoStack([]);
  };

  const handleUndo = () => {
    if (undoStack.length > 0) {
      const prev = undoStack[undoStack.length - 1];
      setRedoStack((r) => [...r, expression]);
      setExpression(prev);
      setDisplay(prev || "0");
      setUndoStack((s) => s.slice(0, -1));
    }
  };

  const handleRedo = () => {
    if (redoStack.length > 0) {
      const next = redoStack[redoStack.length - 1];
      setUndoStack((u) => [...u, expression]);
      setExpression(next);
      setDisplay(next || "0");
      setRedoStack((r) => r.slice(0, -1));
    }
  };

  const handleBinaryUndo = () => {
    if (binaryUndoStack.length > 0) {
      const prev = binaryUndoStack[binaryUndoStack.length - 1];
      setBinaryRedoStack((r) => [...r, binaryExpression]);
      setBinaryExpression(prev);
      setBinaryDisplay(prev || "0");
      setBinaryUndoStack((s) => s.slice(0, -1));
    }
  };

  const handleBinaryRedo = () => {
    if (binaryRedoStack.length > 0) {
      const next = binaryRedoStack[binaryRedoStack.length - 1];
      setBinaryUndoStack((u) => [...u, binaryExpression]);
      setBinaryExpression(next);
      setBinaryDisplay(next || "0");
      setBinaryRedoStack((r) => r.slice(0, -1));
    }
  };

  const setActiveError = isBinary ? setBinaryError : setError;
  const setActiveDisplay = isBinary ? setBinaryDisplay : setDisplay;
  const setActiveExpression = isBinary ? setBinaryExpression : setExpression;
  const evaluate = (text: string) => isBinary ? evaluateExpression(text, false, binaryBase) : evaluateExpression(text, degMode);

  const writeInput = (next: string) => {
    if (next.length > MAX_EXPRESSION_LENGTH) return setActiveError("Expression exceeds the 512-character limit.");
    if (isBinary) pushBinaryUndo(); else pushUndo();
    setActiveError(null);
    setPreview("");
    setActiveExpression(next);
    setActiveDisplay(next.replace(/\*\*/g, "^").replace(/\*/g, "×").replace(/\//g, "÷").replace(/-/g, "−") || "0");
  };

  const appendInput = (token: string, paste = false) => {
    let previous = activeDisplay === "Error" ? "" : activeExpression;
    if (previous === "0" && paste) previous = "";
    if (token.length + previous.length > MAX_EXPRESSION_LENGTH) return setActiveError("Expression exceeds the 512-character limit.");
    const next = previous + token;
    if (paste) {
      if (!token.trim()) return setActiveError("No expression to paste.");
      const checked = evaluate(next);
      if (checked.error) return setActiveError(checked.error);
    }
    writeInput(next);
  };

  const handleEquals = () => {
    if (!activeExpression) return;
    const { result, error: reason } = evaluate(activeExpression);
    if (result === null) { setActiveError(reason); setActiveDisplay("Error"); return; }
    const raw = isBinary ? formatBaseValue(result, binaryBase) : String(result);
    if (raw.length > MAX_EXPRESSION_LENGTH) return setActiveError("Result exceeds the input limit.");
    const formatted = isBinary ? raw : formatNumber(Number(result));
    addHistory({ expression: activeExpression, result: formatted, pinned: false });
    writeInput(raw);
    setActiveDisplay(formatted);
  };

  const handleBinaryBaseChange = (base: BinaryBase) => {
    if (base === binaryBase) return;
    const parsed = parseBaseValue(binaryExpression || "0", binaryBase);
    if (parsed === null) return setBinaryError("Finish the expression before switching bases.");
    if (base !== "DEC" && typeof parsed === "number" && !Number.isInteger(parsed)) return setBinaryError("This base uses whole numbers; see the fractional conversion below.");
    const converted = formatBaseValue(parsed, base);
    if (converted.length > MAX_EXPRESSION_LENGTH) return setBinaryError("Conversion exceeds the input limit.");
    setBinaryBase(base);
    setBinaryDisplay(converted);
    setBinaryExpression(converted);
    setBinaryUndoStack([]); setBinaryRedoStack([]);
    setBinaryError(null);
  };

  const handleMemory = (action: string) => {
    if (action === "mc") { memoryClear(); setError(null); return; }
    if (!Number.isFinite(memory)) return setError("Memory is invalid. Use MC to clear it.");
    if (action === "mr") { writeInput(String(memory)); return; }
    const checked = evaluateExpression(expression || "0", degMode);
    if (checked.result === null) return setError(checked.error);
    const next = action === "m+" ? memory + checked.result : memory - checked.result;
    if (!Number.isFinite(next)) return setError("Memory result is not finite.");
    setMemory(next); setError(null);
  };

  const handleCopy = async () => {
    const textToCopy = activeDisplay === "Error" ? activeExpression : activeDisplay;
    try {
      await navigator.clipboard.writeText(textToCopy.replace(/,/g, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = textToCopy.replace(/,/g, "");
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  const handleButtonPress = (btn: CalcButton) => {
    switch (btn.value) {
      case "clear": writeInput(""); break;
      case "backspace": writeInput(activeExpression.slice(0, -1)); break;
      case "equals": handleEquals(); break;
      case "mc": case "mr": case "m+": case "m-": handleMemory(btn.value); break;
      default: appendInput(btn.value);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (historyOpen || event.nativeEvent.isComposing || event.altKey) return;
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() === "c") { event.preventDefault(); void handleCopy(); }
      if (key.toLowerCase() === "z" || key.toLowerCase() === "y") {
        event.preventDefault(); setActiveError(null);
        const redo = key.toLowerCase() === "y" || event.shiftKey;
        if (isBinary) { if (redo) handleBinaryRedo(); else handleBinaryUndo(); }
        else { if (redo) handleRedo(); else handleUndo(); }
      }
      return; // Actual paste supplies clipboardData synchronously in onPaste.
    }
    if (key === "Escape") close();
    else if (key === "Enter" && event.target instanceof HTMLButtonElement) return;
    else if (key === "Enter" || key === "=") handleEquals();
    else if (key === "Backspace") writeInput(activeExpression.slice(0, -1));
    else if (isBinary ? (isValidDigitForBase(key, binaryBase) || /^[()+\-*/%]$/.test(key) || (key === "." && binaryBase === "DEC")) : /^[a-z0-9.()+\-*/%^!π√]$/i.test(key)) {
      appendInput(isBinary ? key.toUpperCase() : key);
      event.currentTarget.focus({ preventScroll: true });
    } else return;
    event.preventDefault(); event.stopPropagation();
  };

  // Button styling
  const getButtonStyle = (btn: CalcButton) => {
    const base = "h-12 sm:h-14 rounded-2xl text-base sm:text-lg font-medium flex items-center justify-center";

    if (btn.type === "number") {
      return cn(base, "bg-white/[0.06] hover:bg-white/[0.12] text-white", "border border-white/[0.04] hover:border-white/[0.08]");
    }

    if (btn.type === "operator") {
      return cn(base, "bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300", "border border-indigo-500/20 hover:border-indigo-500/30");
    }

    if (btn.type === "action") {
      if (btn.label === "=") {
        return cn(base, "bg-indigo-500 hover:bg-indigo-400 text-white", "shadow-lg shadow-indigo-500/25", "border border-indigo-400/30");
      }
      if (btn.label === "C") {
        return cn(base, "bg-red-500/15 hover:bg-red-500/25 text-red-300", "border border-red-500/20 hover:border-red-500/30");
      }
      return cn(base, "bg-white/[0.06] hover:bg-white/[0.12] text-white/70", "border border-white/[0.04]");
    }

    if (btn.type === "scientific") {
      return cn(base, "bg-white/[0.04] hover:bg-white/[0.08] text-white/60 text-sm", "border border-white/[0.03] hover:border-white/[0.06]");
    }

    return base;
  };

  if (!isOpen) {
    return (
      <>
        <motion.button
          type="button"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.95 }}
          onClick={open}
          aria-label="Open calculator"
          className="fixed z-[10010] w-12 h-12 rounded-2xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/30 flex items-center justify-center border border-indigo-400/20 pointer-events-auto"
          style={{ bottom: "calc(var(--shell-overlap, 4.7rem) + .75rem)", insetInlineEnd: "max(.75rem, env(safe-area-inset-right))" }}
        >
          <Calculator className="w-6 h-6" />
        </motion.button>
        <HistoryPanel isOpen={historyOpen} onClose={() => setHistoryOpen(false)} />
      </>
    );
  }

  return (
    <>
      <AnimatePresence>
        {isOpen && !isMinimized && (
          <motion.div
            ref={containerRef}
            role="dialog" aria-label="Calculator" tabIndex={-1}
            onKeyDown={handleKeyDown}
            onPaste={event => { event.preventDefault(); appendInput(event.clipboardData.getData("text/plain"), true); }}
            initial={{ scale: 0.8, opacity: 0, y: 50 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.8, opacity: 0, y: 50 }}
            transition={{ type: "spring", stiffness: 350, damping: 30 }}
            drag
            dragControls={dragControls}
            dragMomentum={false}
            dragElastic={0.05}
            dragConstraints={dragBounds}
            onDragEnd={handleDragEnd}
            style={{
              x,
              y,
              position: "fixed",
              top: 0,
              left: 0,
              zIndex: 10020,
              width: "min(360px, calc(100vw - 1.5rem))",
              transformOrigin: "top left",
              scale: modalScale,
            }}
            className="select-none"
          >
            {/* Glow effect */}
            <div className="absolute -inset-1 bg-indigo-500/20 rounded-[2rem] blur-xl opacity-50 pointer-events-none" />

            <div
              ref={contentRef}
              className="relative bg-slate-950/90 backdrop-blur-2xl rounded-3xl border border-white/[0.08] shadow-2xl shadow-black/50 overflow-hidden"
              style={{ contain: "layout style" }}
            >
              {/* Top gradient line */}
              <div className="absolute top-0 left-4 right-4 h-px bg-gradient-to-r from-transparent via-indigo-500/50 to-transparent pointer-events-none" />

              {/* Header / Drag Handle */}
              <div
                className="flex items-center justify-between px-4 pt-3 pb-2 cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => dragControls.start(e)}
              >
                <div className="flex items-center gap-2">
                  <GripHorizontal className="w-4 h-4 text-white/20" />
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
                    <div className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={toggleScientific}
                    className={cn("p-1.5 rounded-lg transition-colors", isScientific ? "bg-indigo-500/20 text-indigo-400" : "hover:bg-white/10 text-white/40")}
                    title="Scientific mode"
                  >
                    <FunctionSquare className="w-4 h-4" />
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={toggleBinary}
                    className={cn("p-1.5 rounded-lg transition-colors", isBinary ? "bg-indigo-500/20 text-indigo-400" : "hover:bg-white/10 text-white/40")}
                    title="Binary mode"
                  >
                    <Binary className="w-4 h-4" />
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => setHistoryOpen(true)}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-white/40 transition-colors"
                    title="History"
                  >
                    <History className="w-4 h-4" />
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={minimize}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-white/40 transition-colors"
                    title="Minimize"
                  >
                    <Minus className="w-4 h-4" />
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={close}
                    data-back-dismiss
                    aria-label="Close calculator"
                    className="p-1.5 rounded-lg hover:bg-red-500/20 text-white/40 hover:text-red-400 transition-colors"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </motion.button>
                </div>
              </div>

              {/* Display — FIXED HEIGHT to eliminate layout shift */}
              <div className="px-4 pb-3 sm:px-5">
                <div className="bg-white/[0.03] rounded-2xl px-4 py-2 border border-white/[0.05]" style={{ contain: "layout" }}>
                  {/* Expression line — fixed min-height */}
                  <div
                    ref={displayRef}
                    className="text-right text-white/40 text-sm font-mono overflow-x-auto whitespace-nowrap scrollbar-none"
                    style={{ minHeight: "1.25rem", contain: "layout" }}
                  >
                    {activeExpression || "\u00A0"}
                  </div>
                  {/* Main display — fixed min-height (ensures no height jump when switching between numbers and operators) */}
                  <div
                    className="text-right mt-1"
                    style={{ minHeight: "2.75rem", contain: "layout" }}
                  >
                    <div
                      key={activeDisplay}
                      className={cn(
                        "text-4xl font-light tracking-tight font-mono whitespace-nowrap overflow-hidden",
                        activeError ? "text-red-400" : "text-white"
                      )}
                    >
                      {activeDisplay}
                    </div>
                  </div>
                  {/* Preview — fixed min-height, always rendered (no AnimatePresence mount/unmount) */}
                  <div
                    className="text-right text-indigo-400/60 text-sm font-mono"
                    style={{ minHeight: "1.25rem", contain: "layout" }}
                  >
                     {activeError ? <span role="alert" className="text-red-400">{activeError}</span> : preview && !isBinary ? `= ${preview}` : "\u00A0"}
                  </div>
                  {/* Memory indicator */}
                  {!isBinary && memory !== 0 && (
                    <div className="flex items-center gap-1 mt-1 justify-end">
                      <span className="text-[12px] text-amber-400/60 uppercase tracking-wider font-medium">
                        M {formatNumber(memory)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {isBinary && (
                <div className="px-4 pb-2 sm:px-5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    {BINARY_BASES.map((base) => (
                      <button
                        key={base}
                        onClick={() => handleBinaryBaseChange(base)}
                        className={cn(
                          "px-3 py-1 rounded-lg text-[12px] font-semibold uppercase tracking-wider transition-colors",
                          base === binaryBase
                            ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                            : "bg-white/[0.04] text-white/40 border border-white/[0.05] hover:bg-white/[0.08]"
                        )}
                      >
                        {base}
                      </button>
                    ))}
                  </div>
                  {binaryBase === "HEX" && (
                    <div className="grid grid-cols-3 gap-1.5 mb-2">
                      {HEX_BUTTONS.map((btn) => (
                        <CalcButton
                          key={btn.label}
                          onClick={() => appendInput(btn.value)}
                          label={btn.label}
                          className={getButtonStyle(btn)}
                        >
                          {btn.label}
                        </CalcButton>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {BINARY_BASES.map((base) => (
                      <div
                        key={base}
                        className="bg-white/[0.03] rounded-xl p-2 border border-white/[0.05]"
                      >
                        <div className="text-[12px] text-white/30 uppercase tracking-wider mb-1">{base}</div>
                        <div className="text-white text-sm font-mono truncate">
                          {binaryConversions[base]}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Memory buttons */}
              {!isBinary && (
                <div className="grid grid-cols-4 gap-1.5 px-4 pb-1.5 sm:px-5">
                  {MEMORY_BUTTONS.map((btn) => (
                    <CalcButton
                      key={btn.label}
                      onClick={() => handleButtonPress(btn)}
                      label={btn.label}
                      className={cn(
                        "h-9 rounded-xl text-xs font-medium",
                        "bg-white/[0.04] hover:bg-white/[0.08] text-white/50",
                        "border border-white/[0.03]"
                      )}
                    >
                      {btn.label}
                    </CalcButton>
                  ))}
                </div>
              )}

              {/* Basic buttons */}
              <div className="px-4 pb-4 sm:px-5">
                <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                  {BASIC_BUTTONS.flat().map((btn) => (
                    <CalcButton
                       key={`${btn.value}-${btn.label}`}
                       onClick={() => handleButtonPress(btn)}
                       disabled={isBinary && btn.type === "number" && !(btn.value === "." ? binaryBase === "DEC" : isValidDigitForBase(btn.value, binaryBase))}
                      label={btn.label}
                      className={cn(
                        getButtonStyle(btn),
                        btn.span === 2 ? "col-span-2" : ""
                      )}
                    >
                      {btn.label}
                    </CalcButton>
                  ))}
                </div>

                {/* Scientific buttons */}
                {isScientific && !isBinary && (
                  <div className="mt-2 space-y-1.5">
                    {SCIENTIFIC_BUTTONS.map((row, rowIdx) => (
                      <div key={rowIdx} className="grid grid-cols-4 gap-1.5 sm:gap-2">
                        {row.map((item) => {
                          const btn = inverse && ["sin(", "cos(", "tan("].includes(item.value) ? { ...item, label: `a${item.label}`, value: `a${item.value}` } : item;
                          return (
                          <CalcButton
                            key={btn.value}
                            onClick={() => handleButtonPress(btn)}
                            label={btn.label}
                            className={getButtonStyle(btn)}
                          >
                            {btn.label}
                          </CalcButton>
                          );
                        })}
                      </div>
                    ))}
                    <div className="grid grid-cols-4 gap-1.5">
                    {['(', ')'].map(paren => <CalcButton key={paren} label={paren} className="h-10 rounded-xl bg-white/[0.04] text-white/60" onClick={() => appendInput(paren)}>{paren}</CalcButton>)}
                    <CalcButton label="Inverse trig" active={inverse} className="h-10 rounded-xl bg-white/[0.04] text-xs text-white/60" onClick={() => setInverse(!inverse)}>{inverse ? 'INV on' : 'INV'}</CalcButton>
                    <CalcButton
                      onClick={() => setDegMode(!degMode)}
                      active={degMode}
                      label="Deg/Rad"
                      className={cn(
                        "h-10 rounded-xl text-xs font-medium w-full",
                        degMode
                          ? "bg-amber-500/15 text-amber-300 border border-amber-500/20"
                          : "bg-white/[0.04] hover:bg-white/[0.08] text-white/50 border border-white/[0.03]"
                      )}
                    >
                      {degMode ? "DEG" : "RAD"}
                    </CalcButton>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimized state */}
      <AnimatePresence>
        {isOpen && isMinimized && (
          <motion.div
            initial={{ scale: 0.8, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.8, opacity: 0, y: 20 }}
            className="fixed bottom-6 right-6 z-[10020]"
            style={{ bottom: "calc(var(--shell-overlap, 4.7rem) + .75rem)", insetInlineEnd: "max(.75rem, env(safe-area-inset-right))" }}
          >
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={maximize}
              className="w-14 h-14 rounded-2xl bg-indigo-500 text-white shadow-xl shadow-indigo-500/30 flex items-center justify-center border border-indigo-400/20"
            >
              <Maximize2 className="w-5 h-5" />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      <HistoryPanel isOpen={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}
