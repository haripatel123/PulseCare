import { motion } from 'framer-motion';
import type { CSSProperties, ReactNode } from 'react';

export interface SegmentedToggleOption<T extends string> {
  value: T;
  label: ReactNode;
}

interface SegmentedToggleProps<T extends string> {
  value: T;
  onChange: (next: T) => void;
  options: Array<SegmentedToggleOption<T>>;
  /**
   * Unique id for the sliding thumb's shared-element animation.
   * Give each toggle on the page its own layoutId.
   */
  layoutId: string;
  /** Background behind the row. Defaults to a muted mint. */
  trackBg?: string;
  /** Color of the sliding thumb. Defaults to white. */
  thumbBg?: string;
  /** Ink of the active option. Defaults to brand teal. */
  activeInk?: string;
  /** Ink of the inactive options. Defaults to muted slate. */
  inactiveInk?: string;
  /** Extra styles on the row. */
  style?: CSSProperties;
  /** Padding inside the row around the buttons. Defaults to 4. */
  padding?: number;
  /** Button size in px (font-size). Defaults to 13. */
  fontSize?: number;
  /** Button horizontal padding in px. Defaults to 16. */
  buttonPadX?: number;
}

/**
 * Pill-style segmented control with a motion thumb that slides between
 * options via shared-element animation (framer-motion layoutId). Replaces
 * the common pattern of flipping backgroundColor on the active button,
 * which snaps instead of transitioning.
 */
export function SegmentedToggle<T extends string>({
  value,
  onChange,
  options,
  layoutId,
  trackBg = '#e0f0ec',
  thumbBg = '#ffffff',
  activeInk = '#0f766e',
  inactiveInk = '#52736d',
  style,
  padding = 4,
  fontSize = 13,
  buttonPadX = 16,
}: SegmentedToggleProps<T>) {
  return (
    <div
      role="tablist"
      style={{
        display: 'inline-flex',
        background: trackBg,
        padding,
        borderRadius: 9999,
        gap: 2,
        ...style,
      }}
    >
      {options.map(opt => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            role="tab"
            aria-selected={isActive}
            type="button"
            onClick={() => onChange(opt.value)}
            style={{
              position: 'relative',
              border: 'none',
              background: 'transparent',
              padding: `7px ${buttonPadX}px`,
              borderRadius: 9999,
              fontSize,
              fontWeight: 500,
              color: isActive ? activeInk : inactiveInk,
              cursor: 'pointer',
              transition: 'color 180ms ease',
              zIndex: 1,
            }}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.6 }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: thumbBg,
                  borderRadius: 9999,
                  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)',
                  zIndex: -1,
                }}
                aria-hidden="true"
              />
            )}
            <span style={{ position: 'relative' }}>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default SegmentedToggle;
