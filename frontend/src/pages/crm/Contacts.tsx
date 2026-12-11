import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Contacts() {
  return <ResourcePage config={RESOURCES.contacts} />;
}
