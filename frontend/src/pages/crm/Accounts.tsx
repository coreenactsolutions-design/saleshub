import { Link, useNavigate } from 'react-router-dom';
import { Briefcase, FileText } from 'lucide-react';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Accounts() {
  const navigate = useNavigate();
  return (
    <ResourcePage
      config={RESOURCES.accounts}
      hideCreate
      subtitle="Customers are created automatically when a quotation is submitted or a deal is marked Won."
      emptyBody="No customers yet. Submit a quotation or mark an opportunity Won to automatically create a customer account."
      onOpenRecord={(row) => navigate(`/accounts/${row.id}`)}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/opportunities" className="btn btn-sm">
            <Briefcase size={14} /> Pipeline
          </Link>
          <Link to="/quotations" className="btn btn-sm">
            <FileText size={14} /> Quotations
          </Link>
        </div>
      }
    />
  );
}
