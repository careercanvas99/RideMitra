import React from 'react';
import { Check } from 'lucide-react';

export interface RegistrationStepperProps {
  currentStep: 1 | 2 | 3;
}

const STEPS = [
  { num: 1, title: 'Personal Details' },
  { num: 2, title: 'Aadhaar Verification' },
  { num: 3, title: 'Account Activated' },
] as const;

export function RegistrationStepper({ currentStep }: RegistrationStepperProps) {
  return (
    <nav aria-label="Registration Progress" className="w-full py-2">
      <ol className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {STEPS.map((step) => {
          const completed = step.num < currentStep || (currentStep === 3 && step.num === 3);
          const active = step.num === currentStep && currentStep < 3;

          return (
            <li
              key={step.num}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                completed
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : active
                  ? 'border-blue-600 bg-blue-50 text-blue-900'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 tabular-nums ${
                  completed
                    ? 'bg-emerald-600 text-white'
                    : active
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {completed ? <Check className="w-3.5 h-3.5" /> : step.num}
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 tabular-nums">
                  Step {step.num}
                </div>
                <div className="text-xs font-semibold truncate">{step.title}</div>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
