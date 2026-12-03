'use client';

import type { Task } from '../../types';
import Dashboard from '../Dashboard/Dashboard';
import ProductivityHeatmap from '../ProductivityHeatmap/ProductivityHeatmap';
import TaskDialog from '../TaskDialog/TaskDialog';

export default function TaskActivitySheet({ tasks, bn, onClose }: { tasks: Task[]; bn: boolean; onClose: () => void }) {
  return <TaskDialog kind="editor" title={bn ? 'কাজের অগ্রগতি' : 'Productivity dashboard'} onDismiss={onClose}
    subtitle={bn ? 'সাম্প্রতিক কাজের পরিসংখ্যান ও সম্পন্ন করার ইতিহাস।' : 'Recent task activity and completion history.'}
    footer={<button type="button" className="az-dialog-primary" onClick={onClose}>{bn ? 'ঠিক আছে' : 'Done'}</button>}>
    <Dashboard tasks={tasks} bn={bn} />
    <div className="mt-6"><ProductivityHeatmap tasks={tasks} /></div>
  </TaskDialog>;
}
