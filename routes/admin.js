<% layout("layouts/app") -%>
<%- include("admin/topmenu") %>
<%- include("admin/sidebar") %>
<div class="main-panel">
  <div class="content">
    <div class="page-inner">
      <div class="card shadow p-4">
        <h1 class="h3 mb-3">Cryptocurrency exchange settings</h1>
        <p class="text-muted">Per-coin wallet switches and exchange-fee controls are not enabled in this JavaScript version. The checked-in Laravel migration only confirms the global cryptocurrency feature flag; the additional settings columns and deployed table structure must be verified before enabling these controls.</p>
        <a href="/admin/dashboard" class="btn btn-primary">Back to dashboard</a>
      </div>
    </div>
  </div>
</div>
