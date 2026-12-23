import { useTranslation } from '@nocobase/i18n/client';
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BriefcaseBusinessIcon,
  Building2Icon,
  CalendarClockIcon,
  ContactIcon,
  ListTodoIcon,
  PlusIcon,
  ScaleIcon,
  TargetIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';

import { PageContainer } from '#components/page-container';
import { PageHeader } from '#components/page-header';
import { Button } from '#components/ui/button';
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '#components/ui/card';

interface HomeEntry {
  /** Also the locale group under `home.pipeline` or `home.modules`. */
  readonly id: string;
  /** A route of this application, declared in `client/routes.ts`. */
  readonly to: string;
  readonly icon: LucideIcon;
}

/**
 * The sales path the CRM actually implements: a lead is converted into an opportunity, and a won opportunity opens a
 * delivery project. Each entry links to the module that owns that step.
 */
const PIPELINE: readonly HomeEntry[] = [
  { id: 'lead', to: '/crm/leads', icon: UsersIcon },
  { id: 'opportunity', to: '/crm/opportunities', icon: TargetIcon },
  { id: 'project', to: '/crm/projects', icon: BriefcaseBusinessIcon },
];

/** Every CRM workspace page that has its own route. */
const MODULES: readonly HomeEntry[] = [
  { id: 'leads', to: '/crm/leads', icon: UsersIcon },
  { id: 'companies', to: '/crm/companies', icon: Building2Icon },
  { id: 'contacts', to: '/crm/contacts', icon: ContactIcon },
  { id: 'opportunities', to: '/crm/opportunities', icon: TargetIcon },
  { id: 'projects', to: '/crm/projects', icon: BriefcaseBusinessIcon },
  { id: 'tasks', to: '/crm/tasks', icon: ListTodoIcon },
  { id: 'matters', to: '/crm/matters', icon: ScaleIcon },
  { id: 'legalDeadlines', to: '/crm/legal-deadlines', icon: CalendarClockIcon },
];

/**
 * The CRM entry screen. It shows no figures: every number on it would either be invented or need a new data read, so
 * it presents the real modules and the sales path instead, and each action goes to an existing route.
 */
export default function HomePage(): ReactElement {
  const { t } = useTranslation();

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('home.eyebrow')}
        title={t('home.title')}
        description={t('home.description')}
        actions={
          <Button render={<Link to='/crm/leads/new' />} nativeButton={false}>
            <PlusIcon data-icon='inline-start' />
            {t('home.actions.newLead')}
          </Button>
        }
      />
      <PipelineSection />
      <ModulesSection />
    </PageContainer>
  );
}

function SectionHeading({
  id,
  title,
  description,
}: {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}): ReactElement {
  return (
    <div className='flex flex-col gap-1'>
      <h2 id={id} className='font-heading text-base font-medium'>
        {title}
      </h2>
      <p className='max-w-3xl text-sm text-muted-foreground'>{description}</p>
    </div>
  );
}

function PipelineSection(): ReactElement {
  const { t } = useTranslation();

  return (
    <section aria-labelledby='home-pipeline' className='flex flex-col gap-3'>
      <SectionHeading
        id='home-pipeline'
        title={t('home.pipeline.title')}
        description={t('home.pipeline.description')}
      />
      <ol className='grid gap-3 md:grid-cols-3'>
        {PIPELINE.map((step, index) => {
          const Icon = step.icon;
          return (
            <li key={step.id}>
              <Link
                to={step.to}
                className='group flex h-full rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
              >
                <Card className='w-full gap-3 transition-[background-color,box-shadow] duration-200 ease-out group-hover:bg-hover group-hover:shadow-md motion-reduce:transition-none'>
                  <CardHeader className='gap-2'>
                    <div className='flex items-center gap-2'>
                      <span className='flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary ring-1 ring-transparent transition-[background-color,box-shadow] duration-200 ease-out group-hover:bg-primary/10 group-hover:ring-border motion-reduce:transition-none'>
                        <Icon className='size-4' aria-hidden />
                      </span>
                      <span className='text-xs font-medium tracking-wide text-muted-foreground uppercase'>
                        {t('home.pipeline.step', { number: index + 1 })}
                      </span>
                    </div>
                    <CardTitle>{t(`home.pipeline.${step.id}.title`)}</CardTitle>
                    <CardDescription className='leading-6'>
                      {t(`home.pipeline.${step.id}.description`)}
                    </CardDescription>
                  </CardHeader>
                  <CardFooter className='mt-auto justify-between text-sm text-muted-foreground transition-colors duration-200 ease-out group-hover:text-foreground motion-reduce:transition-none'>
                    {t(`home.pipeline.${step.id}.action`)}
                    <ArrowRightIcon
                      className='size-4 transition-transform duration-200 ease-out group-hover:translate-x-1 motion-reduce:transition-none'
                      aria-hidden
                    />
                  </CardFooter>
                </Card>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function ModulesSection(): ReactElement {
  const { t } = useTranslation();

  return (
    <section aria-labelledby='home-modules' className='flex flex-col gap-3'>
      <SectionHeading
        id='home-modules'
        title={t('home.modules.title')}
        description={t('home.modules.description')}
      />
      <ul className='grid gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        {MODULES.map((module) => {
          const Icon = module.icon;
          return (
            <li key={module.id} className='flex'>
              <Link
                to={module.to}
                className='group flex w-full rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
              >
                <Card
                  size='sm'
                  className='w-full gap-2 transition-[background-color,box-shadow] duration-200 ease-out group-hover:bg-hover group-hover:shadow-md motion-reduce:transition-none'
                >
                  <CardHeader className='gap-2'>
                    <div className='flex items-start justify-between gap-2'>
                      <span className='flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-primary ring-1 ring-transparent transition-[background-color,box-shadow] duration-200 ease-out group-hover:bg-primary/10 group-hover:ring-border motion-reduce:transition-none'>
                        <Icon className='size-4' aria-hidden />
                      </span>
                      <ArrowUpRightIcon
                        className='size-4 text-muted-foreground transition-[color,transform] duration-200 ease-out group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none'
                        aria-hidden
                      />
                    </div>
                    <CardTitle>
                      {t(`home.modules.${module.id}.title`)}
                    </CardTitle>
                    <CardDescription className='leading-6'>
                      {t(`home.modules.${module.id}.description`)}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
