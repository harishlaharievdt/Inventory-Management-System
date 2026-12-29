import { useState } from 'react';
import { Pencil, Plus, PowerOff, Search } from 'lucide-react';
import { Badge } from '../../../shared/components/ui/Badge';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { Input } from '../../../shared/components/ui/Input';
import { Loader } from '../../../shared/components/ui/Loader';
import { PaginationBar, Table, type TableColumn } from '../../../shared/components/ui/Table';
import { formatDateTime } from '../../../shared/utils/formatters';
import { DeactivateProductModal } from '../components/DeactivateProductModal';
import { ProductFormModal } from '../components/ProductFormModal';
import { useProductsQuery } from '../hooks/useProducts';
import type { Product } from '../types/product.types';

export function ProductsPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deactivatingProduct, setDeactivatingProduct] = useState<Product | null>(null);

  const isActiveParam =
    statusFilter === 'all' ? undefined : statusFilter === 'active' ? true : false;

  const { data, isLoading, isError } = useProductsQuery({
    search: search.trim() || undefined,
    is_active: isActiveParam,
    page,
    limit: 10,
  });

  const columns: TableColumn<Product>[] = [
    {
      key: 'product_id',
      header: 'Product ID',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-1 rounded-md">
          {row.product_id}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="font-semibold text-slate-900">{row.name}</p>
          <p className="text-xs text-slate-500">SKU: {row.sku}</p>
        </div>
      ),
    },
    {
      key: 'unit',
      header: 'Unit',
      render: (row) => (
        <span className="text-xs uppercase font-medium text-slate-600">{row.unit}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge variant={row.is_active ? 'success' : 'danger'}>
          {row.is_active ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'updated_at',
      header: 'Updated',
      render: (row) => (
        <span className="text-xs text-slate-500">{formatDateTime(row.updated_at)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingProduct(row);
              setFormOpen(true);
            }}
            leftIcon={<Pencil className="w-3.5 h-3.5" />}
          >
            Edit
          </Button>
          {row.is_active && (
            <Button
              variant="ghost"
              size="sm"
              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              onClick={() => {
                setDeactivatingProduct(row);
              }}
              leftIcon={<PowerOff className="w-3.5 h-3.5" />}
            >
              Deactivate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Products Catalog</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Manage product identifiers, SKUs, units, and active status
          </p>
        </div>

        <Button
          onClick={() => {
            setEditingProduct(null);
            setFormOpen(true);
          }}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Add Product
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:px-6">
          <div className="w-full sm:max-w-xs">
            <Input
              placeholder="Search by product ID or name..."
              leftIcon={<Search className="w-4 h-4" />}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="flex items-center gap-2">
            {(['all', 'active', 'inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setStatusFilter(tab);
                  setPage(1);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium capitalize transition cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {isError ? (
          <div className="p-6 text-sm text-rose-600 font-medium">
            Failed to load products from the backend API.
          </div>
        ) : isLoading ? (
          <Loader label="Loading products..." />
        ) : (
          <>
            <Table
              columns={columns}
              data={data?.items ?? []}
              getRowKey={(row) => row.id}
              emptyState={
                <EmptyState
                  title="No products found"
                  description="Try clearing your search filter or create your first product."
                  action={
                    <Button
                      size="sm"
                      onClick={() => {
                        setEditingProduct(null);
                        setFormOpen(true);
                      }}
                      leftIcon={<Plus className="w-4 h-4" />}
                    >
                      Add Product
                    </Button>
                  }
                />
              }
            />
            {data && (
              <PaginationBar
                page={data.pagination.page}
                totalPages={data.pagination.totalPages}
                totalItems={data.pagination.total}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </Card>

      <ProductFormModal
        isOpen={formOpen}
        editingProduct={editingProduct}
        onClose={() => {
          setFormOpen(false);
          setEditingProduct(null);
        }}
      />

      <DeactivateProductModal
        product={deactivatingProduct}
        onClose={() => {
          setDeactivatingProduct(null);
        }}
      />
    </div>
  );
}
