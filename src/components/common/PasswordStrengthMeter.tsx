import React from 'react';
import { Check } from 'lucide-react';
import { evaluatePasswordStrength } from '../../utils/authValidation';

interface PasswordStrengthMeterProps {
  password: string;
}

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({ password }) => {
  const { score, label, checklist } = evaluatePasswordStrength(password);

  const barColor = (segment: number): string => {
    if (score < segment) return 'bg-white/10';
    if (score === 1) return 'bg-red-400/80';
    if (score === 2) return 'bg-amber-300/85';
    if (score === 3) return 'bg-[#D4D4D4]';
    return 'bg-[#F5F5F5]';
  };

  const labelTone =
    score <= 1 && password
      ? 'text-red-300'
      : score === 2
        ? 'text-amber-200'
        : 'text-[#E5E5E5]';

  const rules = [
    { id: 'len', met: checklist.minLength, text: '8+ characters' },
    { id: 'letter', met: checklist.hasLetter, text: 'A letter (A–Z)' },
    { id: 'number', met: checklist.hasNumber, text: 'A number (0–9)' },
  ];

  return (
    <div className="mt-2 space-y-2" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 grid grid-cols-4 gap-1.5" aria-hidden="true">
          {[1, 2, 3, 4].map((seg) => (
            <div
              key={seg}
              className={`h-1.5 rounded-full transition-colors duration-200 ${barColor(seg)}`}
            />
          ))}
        </div>
        <span className={`text-[11px] font-medium shrink-0 ${labelTone}`}>
          {password ? label : 'Strength'}
        </span>
      </div>

      <ul className="grid grid-cols-1 xs:grid-cols-3 sm:grid-cols-3 gap-1.5 text-[11px]">
        {rules.map((rule) => (
          <li
            key={rule.id}
            className={`flex items-center gap-1.5 transition-colors ${
              rule.met ? 'text-[#F5F5F5]' : 'text-[#737373]'
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                rule.met
                  ? 'bg-[#F5F5F5] border-[#F5F5F5] text-[#080808]'
                  : 'bg-transparent border-white/15 text-transparent'
              }`}
              aria-hidden="true"
            >
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </span>
            <span>{rule.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
