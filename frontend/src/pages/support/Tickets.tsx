import { useNavigate } from 'react-router-dom';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Tickets() {
  const navigate = useNavigate();
  return <ResourcePage config={RESOURCES.tickets} onOpenRecord={(row) => navigate(`/tickets/${row.id}`)} />;
}
