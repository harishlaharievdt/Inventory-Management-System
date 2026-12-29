import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { Modal } from '../../../shared/components/ui/Modal';
import type { ApiErrorResponse } from '../../../shared/types/api.types';
import { useCreateProductMutation, useUpdateProductMutation } from '../hooks/useProducts';
import { productFormSchema, type ProductFormValues } from '../schemas/product.schema';
import type { Product } from '../types/product.types';

export function ProductFormModal({
  isOpen,
  editingProduct,
  onClose,
}: {
  isOpen: boolean;
  editingProduct: Product | null;
  onClose: () => void;
}) {
  const isEditing = Boolean(editingProduct);
  const [serverError, setServerError] = useState<string | null>(null);
  const createMutation = useCreateProductMutation();
  const updateMutation = useUpdateProductMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      product_id: '',
      name: '',
      sku: '',
      description: '',
      unit: 'pcs',
      is_active: true,
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingProduct) {
      reset({
        product_id: editingProduct.product_id,
        name: editingProduct.name,
        sku: editingProduct.sku,
        description: editingProduct.description ?? '',
        unit: editingProduct.unit,
        is_active: editingProduct.is_active,
      });
    } else {
      reset({
        product_id: '',
        name: '',
        sku: '',
        description: '',
        unit: 'pcs',
        is_active: true,
      });
    }
  }, [isOpen, editingProduct, reset]);

  const onSubmit = async (values: ProductFormValues) => {
    setServerError(null);
    const payload = {
      product_id: values.product_id,
      name: values.name,
      sku: values.sku,
      description: values.description && values.description.length > 0 ? values.description : null,
      unit: values.unit,
      is_active: values.is_active,
    };

    try {
      if (editingProduct) {
        await updateMutation.mutateAsync({ id: editingProduct.id, payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      onClose();
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setServerError(err.response?.data.message ?? 'Failed to save product.');
      } else {
        setServerError('Unexpected error occurred while saving product.');
      }
    }
  };

  const pending = isSubmitting || createMutation.isPending || updateMutation.isPending;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Product' : 'Add New Product'}
      subtitle={
        isEditing
          ? 'Update product metadata and active status'
          : 'Create a catalog product for FIFO batch tracking'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="product-form" isLoading={pending}>
            {isEditing ? 'Save Changes' : 'Create Product'}
          </Button>
        </>
      }
    >
      <form
        id="product-form"
        onSubmit={(e) => void handleSubmit(onSubmit)(e)}
        className="space-y-4"
      >
        {serverError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {serverError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Product ID"
            placeholder="e.g. PRD006"
            error={errors.product_id?.message}
            {...register('product_id')}
          />
          <Input
            label="SKU"
            placeholder="e.g. SKU-ITEM-006"
            error={errors.sku?.message}
            {...register('sku')}
          />
        </div>

        <Input
          label="Product Name"
          placeholder="e.g. Wireless Barcode Scanner"
          error={errors.name?.message}
          {...register('name')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <Input
            label="Unit"
            placeholder="pcs, roll, box, kg"
            error={errors.unit?.message}
            {...register('unit')}
          />
          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              {...register('is_active')}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Active in catalog</span>
          </label>
        </div>

        <div>
          <label
            htmlFor="product-description"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Description
          </label>
          <textarea
            id="product-description"
            rows={3}
            placeholder="Optional product description..."
            {...register('description')}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          {errors.description && (
            <p className="mt-1 text-xs text-rose-600">{errors.description.message}</p>
          )}
        </div>
      </form>
    </Modal>
  );
}
