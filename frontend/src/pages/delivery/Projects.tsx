import { useNavigate } from 'react-router-dom';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Projects() {
  const navigate = useNavigate();
  return <ResourcePage config={RESOURCES.projects} onOpenRecord={(row) => navigate(`/projects/${row.id}`)} />;
}
