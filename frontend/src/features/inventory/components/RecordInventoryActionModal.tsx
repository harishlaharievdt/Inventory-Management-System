import { useEffect, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { Modal } from '../../../shared/components/ui/Modal';
import type { ApiErrorResponse } from '../../../shared/types/api.types';
import { useRecordPurchaseMutation, useRecordSaleMutation } from '../hooks/useInventory';
import {
  purchaseFormSchema,
  saleFormSchema,
  type PurchaseFormValues,
  type SaleFormValues,
} from '../schemas/inventory.schema';
import type { InventoryOverviewItem } from '../types/inventory.types';

export function RecordInventoryActionModal({
  mode,
  products,
  onClose,
}: {
  mode: 'purchase' | 'sale' | null;
  products: InventoryOverviewItem[];
  onClose: () => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const purchaseMutation = useRecordPurchaseMutation();
  const saleMutation = useRecordSaleMutation();

  const isPurchase = mode === 'purchase';

  const purchaseForm = useForm<PurchaseFormValues>({
    resolver: zodResolver(purchaseFormSchema) as Resolver<PurchaseFormValues>,
    defaultValues: { product_id: '', quantity: 10, unit_price: '100.00' },
  });

  const saleForm = useForm<SaleFormValues>({
    resolver: zodResolver(saleFormSchema) as Resolver<SaleFormValues>,
    defaultValues: { product_id: '', quantity: 5 },
  });

  useEffect(() => {
    if (!mode) return;
    const firstActive = products.find((p) => p.is_active)?.product_id ?? '';
    purchaseForm.reset({ product_id: firstActive, quantity: 10, unit_price: '100.00' });
    saleForm.reset({ product_id: firstActive, quantity: 5 });
  }, [mode, products, purchaseForm, saleForm]);

  const handlePurchaseSubmit = async (values: PurchaseFormValues) => {
    setServerError(null);
    try {
      await purchaseMutation.mutateAsync(values);
      onClose();
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setServerError(err.response?.data.message ?? 'Failed to record purchase.');
      } else {
        setServerError('Unexpected error occurred.');
      }
    }
  };

  const handleSaleSubmit = async (values: SaleFormValues) => {
    setServerError(null);
    try {
      await saleMutation.mutateAsync(values);
      onClose();
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setServerError(err.response?.data.message ?? 'Failed to record sale.');
      } else {
        setServerError('Unexpected error occurred.');
      }
    }
  };

  const pending = purchaseMutation.isPending || saleMutation.isPending;

  return (
    <Modal
      isOpen={Boolean(mode)}
      onClose={onClose}
      title={isPurchase ? 'Record Stock Purchase' : 'Record FIFO Sale'}
      subtitle={
        isPurchase
          ? 'Creates a new inventory batch at the given unit cost'
          : 'Consumes oldest batches first and computes exact FIFO cost on the backend'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="inventory-action-form" isLoading={pending}>
            {isPurchase ? 'Record Purchase' : 'Record Sale'}
          </Button>
        </>
      }
    >
      {isPurchase ? (
        <form
          id="inventory-action-form"
          onSubmit={(e) => void purchaseForm.handleSubmit(handlePurchaseSubmit)(e)}
          className="space-y-4"
        >
          {serverError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {serverError}
            </div>
          )}

          <div>
            <label
              htmlFor="purchase-product"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Product
            </label>
            <select
              id="purchase-product"
              {...purchaseForm.register('product_id')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="">Select a product...</option>
              {products
                .filter((p) => p.is_active)
                .map((p) => (
                  <option key={p.id} value={p.product_id}>
                    {p.product_id} — {p.product_name}
                  </option>
                ))}
            </select>
            {purchaseForm.formState.errors.product_id && (
              <p className="mt-1 text-xs text-rose-600">
                {purchaseForm.formState.errors.product_id.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Quantity"
              type="number"
              min={1}
              error={purchaseForm.formState.errors.quantity?.message}
              {...purchaseForm.register('quantity')}
            />
            <Input
              label="Unit Cost (₹)"
              type="text"
              placeholder="100.00"
              error={purchaseForm.formState.errors.unit_price?.message}
              {...purchaseForm.register('unit_price')}
            />
          </div>
        </form>
      ) : (
        <form
          id="inventory-action-form"
          onSubmit={(e) => void saleForm.handleSubmit(handleSaleSubmit)(e)}
          className="space-y-4"
        >
          {serverError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {serverError}
            </div>
          )}

          <div>
            <label
              htmlFor="sale-product"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Product
            </label>
            <select
              id="sale-product"
              {...saleForm.register('product_id')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="">Select a product...</option>
              {products
                .filter((p) => p.is_active)
                .map((p) => (
                  <option key={p.id} value={p.product_id}>
                    {p.product_id} — {p.product_name} (Avail: {p.current_quantity})
                  </option>
                ))}
            </select>
            {saleForm.formState.errors.product_id && (
              <p className="mt-1 text-xs text-rose-600">
                {saleForm.formState.errors.product_id.message}
              </p>
            )}
          </div>

          <Input
            label="Quantity to Sell"
            type="number"
            min={1}
            error={saleForm.formState.errors.quantity?.message}
            {...saleForm.register('quantity')}
          />
        </form>
      )}
    </Modal>
  );
}
