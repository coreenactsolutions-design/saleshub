import { Link } from 'react-router-dom';
import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Partners() {
  return (
    <ResourcePage
      config={RESOURCES.partners}
      toolbarExtra={
        <Link className="btn btn-sm" to="/deal-registrations">
          Deal registrations
        </Link>
      }
    />
  );
}
