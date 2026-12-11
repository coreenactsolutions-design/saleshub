import { useNavigate } from 'react-router-dom';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Accounts() {
  const navigate = useNavigate();
  return (
    <ResourcePage
      config={RESOURCES.accounts}
      onOpenRecord={(row) => navigate(`/accounts/${row.id}`)}
      actions={<span className="badge badge-brand">360° customer view</span>}
    />
  );
}
