import { useState } from 'react';
import axios from 'axios';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../../../shared/components/ui/Button';
import { Modal } from '../../../shared/components/ui/Modal';
import type { ApiErrorResponse } from '../../../shared/types/api.types';
import { useDeactivateProductMutation } from '../hooks/useProducts';
import type { Product } from '../types/product.types';

export function DeactivateProductModal({
  product,
  onClose,
}: {
  product: Product | null;
  onClose: () => void;
}) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mutation = useDeactivateProductMutation();

  const handleConfirm = async () => {
    if (!product) return;
    setErrorMsg(null);
    try {
      await mutation.mutateAsync(product.id);
      onClose();
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setErrorMsg(err.response?.data.message ?? 'Unable to deactivate product.');
      } else {
        setErrorMsg('Unexpected error occurred.');
      }
    }
  };

  return (
    <Modal
      isOpen={Boolean(product)}
      onClose={onClose}
      title="Deactivate or Remove Product"
      subtitle={product ? `${product.product_id} — ${product.name}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isLoading={mutation.isPending}
            onClick={() => void handleConfirm()}
          >
            Confirm
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
            {errorMsg}
          </div>
        )}
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Products with existing inventory batches or transaction history are{' '}
            <strong>soft-deactivated</strong> (`is_active = false`) to preserve FIFO audit
            integrity. Unused products without history are safely removed.
          </p>
        </div>
      </div>
    </Modal>
  );
}
