import React from 'react';
import { Search, X, Calendar, History, Radio } from 'lucide-react';
import { getTranslation } from '../translations';

function getISTDateKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

export default function SearchBar({
  searchQuery,
  setSearchQuery,
  lang,
  totalResults,
  selectedDate = '', // '' = Today Live, 'all' = All Archive, 'YYYY-MM-DD' = Specific date
  onSelectDate,
  availableDates = [],
}) {
  const t = getTranslation(lang);
  const todayKey = getISTDateKey(0);
  const yesterdayKey = getISTDateKey(-1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', margin: '1.25rem 0' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1rem',
        flexWrap: 'wrap',
      }}>
        {/* Search Input Box */}
        <div style={{
          position: 'relative',
          flex: 1,
          minWidth: '260px',
          maxWidth: '580px',
        }}>
          <div style={{
            position: 'absolute',
            left: '0.85rem',
            top: '50%',
            transform: 'translateY(-50%)',
            color: 'var(--text-muted)',
            display: 'flex',
            alignItems: 'center',
          }}>
            <Search size={16} />
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            style={{
              width: '100%',
              padding: '0.6rem 2.2rem 0.6rem 2.4rem',
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
              fontSize: '0.9rem',
              outline: 'none',
              transition: 'border-color var(--transition-fast)',
            }}
            onFocus={(e) => (e.target.style.borderColor = 'var(--gov-navy)')}
            onBlur={(e) => (e.target.style.borderColor = 'var(--border-color)')}
          />

          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute',
                right: '0.75rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
                padding: '0.2rem',
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Result Counter */}
        <div style={{
          fontSize: '0.85rem',
          color: 'var(--text-muted)',
          fontWeight: '600',
        }}>
          {lang === 'hi' ? `${totalResults} विज्ञप्तियां उपलब्ध` : `${totalResults} releases available`}
        </div>
      </div>

      {/* Historical Date Picker & Archive Selector Bar */}
      {onSelectDate && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          flexWrap: 'wrap',
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-sm)',
          padding: '0.55rem 0.85rem',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <span style={{
              fontSize: '0.78rem',
              fontWeight: '700',
              color: 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              marginRight: '4px',
            }}>
              <Calendar size={14} color="var(--gov-navy)" />
              {lang === 'hi' ? 'तिथि के अनुसार समाचार:' : 'News by Date:'}
            </span>

            <button
              type="button"
              onClick={() => onSelectDate('')}
              style={{
                padding: '0.3rem 0.65rem',
                fontSize: '0.76rem',
                fontWeight: '700',
                borderRadius: 'var(--radius-sm)',
                background: !selectedDate ? 'var(--gov-navy)' : 'var(--bg-subtle)',
                color: !selectedDate ? '#ffffff' : 'var(--text-secondary)',
                border: '1px solid var(--border-color)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
              }}
            >
              <Radio size={11} />
              {lang === 'hi' ? 'आज (लाइव)' : 'Today (Live)'}
            </button>

            <button
              type="button"
              onClick={() => onSelectDate(yesterdayKey)}
              style={{
                padding: '0.3rem 0.65rem',
                fontSize: '0.76rem',
                fontWeight: '700',
                borderRadius: 'var(--radius-sm)',
                background: selectedDate === yesterdayKey ? 'var(--gov-navy)' : 'var(--bg-subtle)',
                color: selectedDate === yesterdayKey ? '#ffffff' : 'var(--text-secondary)',
                border: '1px solid var(--border-color)',
                cursor: 'pointer',
              }}
            >
              {lang === 'hi' ? 'कल' : 'Yesterday'}
            </button>

            <button
              type="button"
              onClick={() => onSelectDate('all')}
              style={{
                padding: '0.3rem 0.65rem',
                fontSize: '0.76rem',
                fontWeight: '700',
                borderRadius: 'var(--radius-sm)',
                background: selectedDate === 'all' ? 'var(--gov-navy)' : 'var(--bg-subtle)',
                color: selectedDate === 'all' ? '#ffffff' : 'var(--text-secondary)',
                border: '1px solid var(--border-color)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer',
              }}
            >
              <History size={12} />
              {lang === 'hi' ? 'संपूर्ण संग्रह (Archive)' : 'All Archive'}
            </button>

            {/* Quick chips for recent dates archived in Firebase */}
            {availableDates
              .filter((d) => d !== todayKey && d !== yesterdayKey)
              .slice(0, 3)
              .map((dKey) => (
                <button
                  key={dKey}
                  type="button"
                  onClick={() => onSelectDate(dKey)}
                  style={{
                    padding: '0.3rem 0.6rem',
                    fontSize: '0.74rem',
                    fontWeight: '600',
                    borderRadius: 'var(--radius-sm)',
                    background: selectedDate === dKey ? 'var(--gov-navy)' : 'var(--bg-subtle)',
                    color: selectedDate === dKey ? '#ffffff' : 'var(--text-secondary)',
                    border: '1px solid var(--border-color)',
                    cursor: 'pointer',
                  }}
                >
                  {dKey}
                </button>
              ))}
          </div>

          {/* Native Calendar Date Picker */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-muted)' }}>
              {lang === 'hi' ? 'तारीख चुनें:' : 'Pick Date:'}
            </label>
            <input
              type="date"
              max={todayKey}
              value={selectedDate && selectedDate !== 'all' ? selectedDate : todayKey}
              onChange={(e) => {
                const val = e.target.value;
                onSelectDate(val === todayKey ? '' : val);
              }}
              style={{
                padding: '0.28rem 0.5rem',
                fontSize: '0.78rem',
                fontWeight: '600',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
