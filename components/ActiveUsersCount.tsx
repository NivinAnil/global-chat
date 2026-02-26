import React from 'react';

interface ActiveUsersCountProps {
  count: number;
}

const ActiveUsersCount: React.FC<ActiveUsersCountProps> = ({ count }) => {
  return (
    <span className="inline-flex items-center gap-1 bg-[#d4d4d4] text-[#1e1e1e] rounded px-2 py-0.5 font-mono text-xs font-semibold shadow">
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2h5M9 17v-1a4 4 0 018-8V6a2 2 0 00-2-2h-2a2 2 0 00-2 2v2a4 4 0 018 8v1m-6-7v1a2 2 0 012 2h4" /></svg>
      {count} online
    </span>
  );
};

export default ActiveUsersCount;
