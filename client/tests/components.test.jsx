import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DataTable, StatusBadge, UiProvider, useUi, Pagination } from '../src/components/ui';
import { GlobalDialer, Keypad, CallStateBadge } from '../src/components/call';
import { calcEmi } from '../src/pages/Schemes';
import { fmtDuration, fromLocalInput, setDisplayTimezone } from '../src/utils/format';
import { NAV } from '../src/constants';

vi.mock('../src/context/CallContext', () => ({
  useCall: () => ({ activeCall: null, dial: vi.fn(), dialing: false, capabilities: { demo: true }, undisposed: [] }),
}));
vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({ can: () => true, user: { preferences: { defaultCountry: 'IN' } } }),
}));

describe('UI components', () => {
  it('DataTable renders rows, sorts and paginates', () => {
    const onSort = vi.fn(); const onPage = vi.fn();
    render(<DataTable columns={[{ key: 'name', label: 'Name', sortable: true }, { key: 'n', label: 'N' }]} rows={[{ id: 1, name: 'Asha', n: 3 }, { id: 2, name: 'Ravi', n: 5 }]} onSort={onSort} sort={{ sort: 'name', order: 'asc' }} meta={{ page: 1, pageSize: 2, total: 4, totalPages: 2 }} onPage={onPage} />);
    expect(screen.getByText('Asha')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /name/i }));
    expect(onSort).toHaveBeenCalledWith('name');
    fireEvent.click(screen.getByLabelText('Next page'));
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it('DataTable shows an empty state', () => {
    render(<DataTable columns={[{ key: 'a', label: 'A' }]} rows={[]} />);
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument();
  });

  it('StatusBadge and call state labels', () => {
    render(<><StatusBadge status="after_call_work" /><CallStateBadge status="on_hold" /></>);
    expect(screen.getByText('After Call Work')).toBeInTheDocument();
    expect(screen.getByText('On hold')).toBeInTheDocument();
  });

  it('Keypad emits digits including * and #', () => {
    const onKey = vi.fn();
    render(<Keypad onKey={onKey} />);
    fireEvent.click(screen.getByLabelText('Key 9'));
    fireEvent.click(screen.getByLabelText('Key #'));
    expect(onKey.mock.calls.map((c) => c[0])).toEqual(['9', '#']);
  });

  it('focuses the phone number field when opening the dialer', () => {
    render(<GlobalDialer />);
    fireEvent.click(screen.getByRole('button', { name: 'Open dialer' }));
    const phoneInput = screen.getByRole('textbox', { name: 'Phone number' });
    expect(phoneInput).toHaveFocus();
    expect(phoneInput).toHaveAttribute('type', 'text');
    expect(phoneInput).toHaveAttribute('autocomplete', 'new-password');
    fireEvent.change(phoneInput, { target: { value: '9876543210' } });
    expect(phoneInput).toHaveValue('9876543210');
  });

  it('confirm dialog resolves with the user choice', async () => {
    let result;
    function Probe() { const { confirm } = useUi(); return <button onClick={async () => { result = await confirm({ title: 'Delete?', message: 'Sure?' }); }}>open</button>; }
    render(<UiProvider><Probe /></UiProvider>);
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByText('Confirm'));
    await vi.waitFor(() => expect(result).toBe(true));
  });

  it('Pagination hides controls for a single page', () => {
    render(<Pagination meta={{ page: 1, pageSize: 25, total: 3, totalPages: 1 }} onPage={() => {}} />);
    expect(screen.getByText('3 records')).toBeInTheDocument();
  });
});

describe('utilities', () => {
  it('EMI calculation matches the reducing-balance formula', () => {
    expect(calcEmi(1000000, 12, 60).emi).toBeCloseTo(22244.45, 1);
    expect(calcEmi(12000, 0, 12).emi).toBe(1000);
    expect(calcEmi(0, 10, 12)).toBeNull();
  });
  it('formats durations and converts IST input to UTC', () => {
    expect(fmtDuration(65)).toBe('1:05');
    expect(fmtDuration(3725)).toBe('1:02:05');
    setDisplayTimezone('Asia/Kolkata');
    expect(fromLocalInput('2026-12-16T10:00')).toBe('2026-12-16T04:30:00.000Z');
  });
  it('navigation has the 16 required sections', () => {
    expect(NAV.map((n) => n.label)).toEqual(['Dashboard', 'Dialer', 'Leads', 'Contacts', 'Campaigns', 'Sales Pipeline', 'Call History', 'Call Recordings', 'Follow-ups', 'Consultations', 'Funding Schemes', 'Employees', 'Live Monitoring', 'Reports', 'Notifications', 'Settings']);
  });
});
