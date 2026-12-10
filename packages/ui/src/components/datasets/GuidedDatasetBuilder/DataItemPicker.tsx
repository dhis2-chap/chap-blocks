import { useEffect, useId, useState } from 'react';
import i18n from '@dhis2/d2-i18n';
import { Button, CircularLoader, Input, Label } from '@dhis2/ui';
import type { DataItem } from './types';
import styles from './GuidedDatasetBuilder.module.css';

const TYPE_LABELS: Record<DataItem['dimensionItemType'], string> = {
    DATA_ELEMENT: i18n.t('Data element'),
    PROGRAM_DATA_ELEMENT: i18n.t('Program data element'),
    INDICATOR: i18n.t('Indicator'),
    PROGRAM_INDICATOR: i18n.t('Program indicator'),
};

export type DataItemPickerProps = {
    label: string;
    value?: DataItem;
    search: (query: string) => Promise<DataItem[]>;
    onChange: (item: DataItem | undefined) => void;
    disabled?: boolean;
};

/** Searches DHIS2 data items through the source and shows the chosen one. */
export const DataItemPicker = ({ label, value, search, onChange, disabled }: DataItemPickerProps) => {
    const id = useId();
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<DataItem[]>();
    const [error, setError] = useState<string>();
    const [isSearching, setIsSearching] = useState(false);

    useEffect(() => {
        if (value) return undefined;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            setIsSearching(true);
            search(query.trim()).then(
                (items) => {
                    if (cancelled) return;
                    setResults(items);
                    setError(undefined);
                    setIsSearching(false);
                },
                (reason: unknown) => {
                    if (cancelled) return;
                    setError(reason instanceof Error ? reason.message : i18n.t('Search failed'));
                    setIsSearching(false);
                },
            );
        }, 300);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [query, search, value]);

    if (value) {
        return (
            <div className={styles.field}>
                <Label>{label}</Label>
                <div className={styles.chosenItem}>
                    <span>
                        <strong>{value.displayName}</strong>
                        <span className={styles.muted}> · {TYPE_LABELS[value.dimensionItemType]}</span>
                    </span>
                    <Button small secondary disabled={disabled} onClick={() => onChange(undefined)}>
                        {i18n.t('Change')}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className={styles.field}>
            <Label htmlFor={id}>{label}</Label>
            <Input
                name={id}
                type="search"
                value={query}
                placeholder={i18n.t('Search data elements and indicators')}
                disabled={disabled}
                onChange={({ value: next }) => setQuery(next ?? '')}
            />
            <div className={styles.results} role="listbox" aria-label={label}>
                {isSearching && !results && <CircularLoader small />}
                {error && <p className={styles.error}>{error}</p>}
                {results?.length === 0 && <p className={styles.muted}>{i18n.t('No data items match')}</p>}
                {results?.map(item => (
                    <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={false}
                        className={styles.resultItem}
                        disabled={disabled}
                        onClick={() => onChange(item)}
                    >
                        <span>{item.displayName}</span>
                        <span className={styles.muted}>{TYPE_LABELS[item.dimensionItemType]}</span>
                    </button>
                ))}
            </div>
        </div>
    );
};
