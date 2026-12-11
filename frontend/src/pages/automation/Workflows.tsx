import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Workflows() {
  return <ResourcePage config={RESOURCES.workflows} />;
}
