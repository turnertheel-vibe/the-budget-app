/**
 * The viewed month, shared by every tab.
 *
 * Home, Activity and Plan used to keep their own month state, so November
 * could be showing on Home while December showed on Activity. The month
 * lives here now: changing it on any tab changes it everywhere, and
 * switching tabs keeps the month. Provided at the tab navigator root in
 * AppNavigator; the Add sheet keeps its own month handling and does not
 * use this.
 */
import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { monthKey } from '../lib/money';

export type MonthContextValue = {
  /** First day of the viewed month, 'YYYY-MM-01'. */
  month: string;
  setMonth: Dispatch<SetStateAction<string>>;
};

const MonthContext = createContext<MonthContextValue | null>(null);

export function MonthProvider({ children }: { children: ReactNode }) {
  const [month, setMonth] = useState(() => monthKey(new Date()));
  return <MonthContext.Provider value={{ month, setMonth }}>{children}</MonthContext.Provider>;
}

export function useMonth(): MonthContextValue {
  const ctx = useContext(MonthContext);
  if (!ctx) throw new Error('useMonth must be used inside MonthProvider');
  return ctx;
}
