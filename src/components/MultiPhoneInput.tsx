import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatRussianPhone } from '../utils/phoneFormat';

interface MultiPhoneInputProps {
  phones: string[];
  onChange: (nextPhones: string[]) => void;
  label?: string;
  required?: boolean;
  maxPhones?: number;
  inputClassName?: string;
  labelClassName?: string;
  addButtonLabel?: string;
  disabled?: boolean;
}

export const MultiPhoneInput: React.FC<MultiPhoneInputProps> = ({
  phones,
  onChange,
  label,
  required = false,
  maxPhones = 6,
  inputClassName = 'w-full px-3 py-2 text-xs rounded-lg border st-border st-surface',
  labelClassName = 'block text-xs st-muted mb-1',
  addButtonLabel = 'Добавить номер',
  disabled = false,
}) => {
  const items = phones.length > 0 ? phones : [''];

  const handleUpdate = (idx: number, rawVal: string) => {
    const formatted = formatRussianPhone(rawVal);
    const next = [...items];
    next[idx] = formatted;
    onChange(next);
  };

  const handleFocus = (idx: number) => {
    if (!items[idx] && !disabled) {
      const next = [...items];
      next[idx] = '+7 ';
      onChange(next);
    }
  };

  const handleBlur = (idx: number) => {
    const val = items[idx] || '';
    if (val.trim() === '+7') {
      const next = [...items];
      next[idx] = '';
      onChange(next);
    }
  };

  const handleAdd = () => {
    if (items.length >= maxPhones || disabled) return;
    onChange([...items, '']);
  };

  const handleRemove = (idx: number) => {
    if (disabled) return;
    if (items.length <= 1) {
      onChange(['']);
      return;
    }
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-1.5">
      {label && <label className={labelClassName}>{label}</label>}
      <div className="space-y-1.5">
        {items.map((val, idx) => (
          <div key={idx} className="flex items-center gap-1.5">
            <input
              type="tel"
              inputMode="tel"
              required={required && idx === 0}
              disabled={disabled}
              value={val}
              onFocus={() => handleFocus(idx)}
              onBlur={() => handleBlur(idx)}
              onChange={(e) => handleUpdate(idx, e.target.value)}
              placeholder="+7 ___ ___-__-__"
              aria-label={idx === 0 ? 'Основной телефон' : `Дополнительный телефон ${idx + 1}`}
              className={`${inputClassName} font-mono tabular-nums`}
            />
            {(items.length > 1 || (val.trim() !== '' && !required)) && !disabled && (
              <button
                type="button"
                onClick={() => handleRemove(idx)}
                title={items.length > 1 ? 'Удалить номер' : 'Очистить номер'}
                aria-label={items.length > 1 ? 'Удалить номер' : 'Очистить номер'}
                className="p-2 rounded-lg border st-border st-surface text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
      {!disabled && items.length < maxPhones && (
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border st-border st-surface text-[11px] font-medium st-accent-text hover:opacity-85 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3 h-3" />
          <span>{addButtonLabel}</span>
        </button>
      )}
    </div>
  );
};
