import * as React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '@/src/components/ui/button';

export interface SearchBarProps {
  children: React.ReactNode;
  onSearch?: () => void;
  onReset?: () => void;
}

export function SearchBar({ children, onSearch, onReset }: SearchBarProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSearch?.();
      }}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4"
    >
      {children}
      <div className="flex items-center gap-2">
        {onSearch ? (
          <Button type="submit" size="sm">
            <Search className="h-3.5 w-3.5" />
            查询
          </Button>
        ) : null}
        {onReset ? (
          <Button type="button" variant="outline" size="sm" onClick={onReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            重置
          </Button>
        ) : null}
      </div>
    </form>
  );
}
